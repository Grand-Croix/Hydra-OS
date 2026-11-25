import { Buffer } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import {
  decodeHeader,
  decodeLine,
  dumpRecords,
  encodeHeader,
  encodeRecord,
  encodeTrailer,
  restoreExpiry,
  restoreRecords,
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
  type SnapshotHeader,
} from '../redis-snapshot.core';

describe('snapshot encoding', () => {
  it('round-trips binary keys and values', () => {
    const record = {
      key: Buffer.from([0xff, 0x00, 0x0a, 0x7b]),
      pttl: 1234,
      value: Buffer.from([0x00, 0x0a, 0x0d, 0xfe]),
    };
    const decoded = decodeLine(encodeRecord(record));
    expect(decoded).toEqual({ kind: 'record', record });
  });

  it('round-trips the header and trailer', () => {
    const header: SnapshotHeader = {
      format: SNAPSHOT_FORMAT,
      version: SNAPSHOT_VERSION,
      dumpedAt: 1_700_000_000_000,
      redisVersion: '7.2.4',
    };
    expect(decodeHeader(encodeHeader(header))).toEqual(header);
    expect(decodeLine(encodeTrailer(42))).toEqual({ kind: 'trailer', keys: 42 });
  });

  it('rejects a header from another format', () => {
    expect(() =>
      decodeHeader(JSON.stringify({ format: 'other', version: 1, dumpedAt: 1, redisVersion: 'x' })),
    ).toThrow();
  });

  it('rejects a line that is neither a record nor a trailer', () => {
    expect(() => decodeLine(JSON.stringify({ k: 'a' }))).toThrow();
  });
});

describe('restoreExpiry', () => {
  it('keeps persistent keys persistent', () => {
    expect(restoreExpiry(-1, 1000, 5000)).toBe(0);
  });

  it('anchors the TTL to the dump time', () => {
    expect(restoreExpiry(10_000, 1000, 5000)).toBe(11_000);
  });

  it('drops keys that expired since the dump', () => {
    expect(restoreExpiry(3000, 1000, 5000)).toBeNull();
    expect(restoreExpiry(4000, 1000, 5000)).toBeNull();
  });
});

function fakeRedis(execResult: [Error | null, unknown][]) {
  const pipeline = { restore: vi.fn(), exec: vi.fn().mockResolvedValue(execResult) };
  const redis = { pipeline: vi.fn().mockReturnValue(pipeline) };
  return { redis, pipeline };
}

describe('restoreRecords', () => {
  const persistent = { key: Buffer.from('a'), pttl: -1, value: Buffer.from('va') };
  const live = { key: Buffer.from('b'), pttl: 10_000, value: Buffer.from('vb') };
  const gone = { key: Buffer.from('c'), pttl: 100, value: Buffer.from('vc') };

  it('restores live keys with absolute expiry and skips expired ones', async () => {
    const { redis, pipeline } = fakeRedis([
      [null, 'OK'],
      [null, 'OK'],
    ]);
    const stats = await restoreRecords(redis, [persistent, live, gone], 1000, 5000);
    expect(stats).toEqual({ restored: 2, expired: 1 });
    expect(pipeline.restore).toHaveBeenNthCalledWith(1, persistent.key, 0, persistent.value, 'REPLACE');
    expect(pipeline.restore).toHaveBeenNthCalledWith(2, live.key, 11_000, live.value, 'REPLACE', 'ABSTTL');
  });

  it('surfaces a RESTORE error', async () => {
    const { redis } = fakeRedis([[new Error('ERR DUMP payload version or checksum are wrong'), null]]);
    await expect(restoreRecords(redis, [persistent], 1000, 5000)).rejects.toThrow('checksum');
  });

  it('skips the round trip when every key expired', async () => {
    const { redis, pipeline } = fakeRedis([]);
    expect(await restoreRecords(redis, [gone], 1000, 5000)).toEqual({ restored: 0, expired: 1 });
    expect(pipeline.exec).not.toHaveBeenCalled();
  });
});

function fakeDumpRedis(batches: Buffer[][], execResults: [Error | null, unknown][][]) {
  const pipeline = { dumpBuffer: vi.fn(), pttl: vi.fn(), exec: vi.fn() };
  for (const result of execResults) pipeline.exec.mockResolvedValueOnce(result);
  const redis = {
    scanBufferStream: () =>
      (async function* () {
        yield* batches;
      })(),
    pipeline: vi.fn(() => pipeline),
  };
  return { redis, pipeline };
}

async function collect(redis: ReturnType<typeof fakeDumpRedis>['redis']) {
  const records = [];
  for await (const record of dumpRecords(redis, 500)) records.push(record);
  return records;
}

describe('dumpRecords', () => {
  const a = Buffer.from('a');
  const b = Buffer.from('b');
  const c = Buffer.from('c');

  it('pairs each key with its own DUMP and PTTL reply across batches', async () => {
    const { redis, pipeline } = fakeDumpRedis(
      [[a, b], [c]],
      [
        [
          [null, Buffer.from('va')],
          [null, -1],
          [null, Buffer.from('vb')],
          [null, 5000],
        ],
        [
          [null, Buffer.from('vc')],
          [null, 7000],
        ],
      ],
    );
    expect(await collect(redis)).toEqual([
      { key: a, pttl: -1, value: Buffer.from('va') },
      { key: b, pttl: 5000, value: Buffer.from('vb') },
      { key: c, pttl: 7000, value: Buffer.from('vc') },
    ]);
    expect(pipeline.dumpBuffer.mock.calls).toEqual([[a], [b], [c]]);
    expect(pipeline.pttl.mock.calls).toEqual([[a], [b], [c]]);
  });

  it('skips keys deleted or expired between SCAN and PTTL', async () => {
    const { redis } = fakeDumpRedis(
      [[a, b, c]],
      [
        [
          [null, null],
          [null, -2],
          [null, Buffer.from('vb')],
          [null, -2],
          [null, Buffer.from('vc')],
          [null, 100],
        ],
      ],
    );
    expect(await collect(redis)).toEqual([{ key: c, pttl: 100, value: Buffer.from('vc') }]);
  });

  it('skips the round trip for an empty SCAN batch', async () => {
    const { redis, pipeline } = fakeDumpRedis([[]], []);
    expect(await collect(redis)).toEqual([]);
    expect(redis.pipeline).not.toHaveBeenCalled();
    expect(pipeline.exec).not.toHaveBeenCalled();
  });

  it('surfaces a DUMP or PTTL error instead of writing a partial snapshot', async () => {
    const dumpFails = fakeDumpRedis(
      [[a]],
      [
        [
          [new Error('ERR dump failed'), null],
          [null, -1],
        ],
      ],
    );
    await expect(collect(dumpFails.redis)).rejects.toThrow('dump failed');
    const ttlFails = fakeDumpRedis(
      [[a]],
      [
        [
          [null, Buffer.from('va')],
          [new Error('ERR pttl failed'), null],
        ],
      ],
    );
    await expect(collect(ttlFails.redis)).rejects.toThrow('pttl failed');
  });
});
