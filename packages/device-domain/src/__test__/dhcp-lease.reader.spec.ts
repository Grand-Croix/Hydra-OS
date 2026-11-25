// Proves the shared lease reader pages through every SCAN cursor, dedupes repeated keys and escapes the zone in the pattern.
import { describe, expect, it, vi } from 'vitest';
import { DhcpLeaseReader, REVOKE_MARKER_TTL_SECONDS } from '../dhcp-lease.reader';

const ZONE = '11111111-1111-1111-1111-111111111111';
const lease = (ip: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ ip, mac: 'aa:bb:cc:dd:ee:ff', hostname: null, expiresAt: 9_999_999_999, ...extra });

function makeTx(store: Record<string, string>) {
  const queued: Array<[string, string]> = [];
  const result = vi.fn(
    async (): Promise<Array<[Error | null, unknown]> | null> => [
      [null, 'OK'],
      [null, 1],
    ],
  );
  const tx = {
    set: vi.fn((key: string, value: string) => {
      queued.push([key, value]);
      return tx;
    }),
    incr: vi.fn(() => tx),
    exec: vi.fn(async () => {
      const results = await result();
      if (results !== null && results.every(([error]) => error === null)) {
        for (const [key, value] of queued) store[key] = value;
      }
      return results;
    }),
    result,
  };
  return tx;
}

function build(pages: Array<[string, string[]]>, store: Record<string, string>) {
  const scan = vi.fn();
  for (const page of pages) scan.mockResolvedValueOnce(page);
  const redis = {
    scan,
    mget: vi.fn(async (...keys: string[]) => keys.map((key) => store[key] ?? null)),
    get: vi.fn(async (key: string) => store[key] ?? null),
    multi: vi.fn(() => makeTx(store)),
    del: vi.fn(),
  };
  return { redis, reader: new DhcpLeaseReader(redis, vi.fn()) };
}

function buildReadWrite(store: Record<string, string>) {
  const tx = makeTx(store);
  const redis = {
    get: vi.fn(async (key: string) => store[key] ?? null),
    multi: vi.fn(() => tx),
    del: vi.fn(async (key: string) => (key in store ? (delete store[key], 1) : 0)),
    scan: vi.fn(async (): Promise<[string, string[]]> => ['0', []]),
    mget: vi.fn(async (...keys: string[]) => keys.map((key) => store[key] ?? null)),
  };
  return { redis, tx, reader: new DhcpLeaseReader(redis, vi.fn()) };
}

describe('DhcpLeaseReader.listForZone', () => {
  it('follows the cursor across pages and reads a key returned twice once', async () => {
    const a = `${ZONE}:dhcp:lease:10.0.0.9`;
    const b = `${ZONE}:dhcp:lease:10.0.0.2`;
    const { redis, reader } = build(
      [
        ['17', [a]],
        ['0', [a, b]],
      ],
      { [a]: lease('10.0.0.9'), [b]: lease('10.0.0.2') },
    );

    const leases = await reader.listForZone(ZONE);

    expect(leases.map((l) => l.ip)).toEqual(['10.0.0.2', '10.0.0.9']);
    expect(redis.scan.mock.calls.map((call) => call[0])).toEqual(['0', '17']);
    expect(redis.mget).toHaveBeenCalledWith(a, b);
  });

  it('escapes glob metacharacters in the zone id', async () => {
    const { redis, reader } = build([['0', []]], {});

    await expect(reader.listForZone('zone*[1]')).resolves.toEqual([]);
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', 'zone\\*\\[1\\]:dhcp:lease:*', 'COUNT', 100);
    expect(redis.mget).not.toHaveBeenCalled();
  });
});

describe('DhcpLeaseReader.revokeForZone', () => {
  it('removes the lease key, writes the revoke marker with a 300s TTL, and returns the lease', async () => {
    const store: Record<string, string> = { [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { tx, reader } = buildReadWrite(store);

    const removed = await reader.revokeForZone(ZONE, '10.0.1.5');

    expect(removed?.ip).toBe('10.0.1.5');
    expect(store[`${ZONE}:dhcp:lease:10.0.1.5`]).toBeUndefined();
    expect(store[`${ZONE}:dhcp:lease-revoke:10.0.1.5`]).toBe('1');
    expect(tx.set).toHaveBeenCalledWith(`${ZONE}:dhcp:lease-revoke:10.0.1.5`, '1', 'EX', REVOKE_MARKER_TTL_SECONDS);
  });

  it('returns null for an address nobody holds and writes no marker', async () => {
    const store: Record<string, string> = {};
    const { redis, reader } = buildReadWrite(store);

    expect(await reader.revokeForZone(ZONE, '10.0.1.5')).toBeNull();
    expect(Object.keys(store)).toEqual([]);
    expect(redis.multi).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('does not touch another zone', async () => {
    const store: Record<string, string> = { [`${ZONE}-2:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { reader } = buildReadWrite(store);

    expect(await reader.revokeForZone(ZONE, '10.0.1.5')).toBeNull();
    expect(store[`${ZONE}-2:dhcp:lease:10.0.1.5`]).toBeDefined();
  });

  it('caps the marker with a TTL so an undrained revocation cannot evict a later tenant of the address', async () => {
    const store: Record<string, string> = { [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { tx, reader } = buildReadWrite(store);

    await reader.revokeForZone(ZONE, '10.0.1.5');

    expect(tx.set).toHaveBeenCalledWith(`${ZONE}:dhcp:lease-revoke:10.0.1.5`, '1', 'EX', 300);
  });

  it('writes the marker before deleting the key, so a renewal racing the two writes is still revoked', async () => {
    const store: Record<string, string> = { [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { redis, tx, reader } = buildReadWrite(store);

    await reader.revokeForZone(ZONE, '10.0.1.5');

    expect(tx.set.mock.invocationCallOrder[0]!).toBeLessThan(redis.del.mock.invocationCallOrder[0]!);
  });

  it('warns instead of failing silently when the held record is unreadable, and leaves both keys alone', async () => {
    const warn = vi.fn();
    const store: Record<string, string> = { [`${ZONE}:dhcp:lease:10.0.1.5`]: 'not-json' };
    const redis = {
      get: vi.fn(async (key: string) => store[key] ?? null),
      multi: vi.fn(() => makeTx(store)),
      del: vi.fn(),
      scan: vi.fn(async (): Promise<[string, string[]]> => ['0', []]),
      mget: vi.fn(async () => []),
    };
    const reader = new DhcpLeaseReader(redis, warn);

    expect(await reader.revokeForZone(ZONE, '10.0.1.5')).toBeNull();
    expect(warn).toHaveBeenCalled();
    expect(store[`${ZONE}:dhcp:lease:10.0.1.5`]).toBeDefined();
    expect(redis.multi).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  // the list paths hide expired records, so an operator can never have seen this lease as held;
  // revoking it would answer 200 with a dead lease instead of 404.
  it('treats an expired-but-unevicted record as not held', async () => {
    const store: Record<string, string> = {
      [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5', { expiresAt: 1 }),
    };
    const { redis, reader } = buildReadWrite(store);

    expect(await reader.revokeForZone(ZONE, '10.0.1.5')).toBeNull();
    expect(redis.multi).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('queues the marker and moves the zone generation in one transaction before the lease delete', async () => {
    const store = { [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { redis, reader, tx } = buildReadWrite(store);
    await reader.revokeForZone(ZONE, '10.0.1.5');
    expect(tx.set).toHaveBeenCalledWith(`${ZONE}:dhcp:lease-revoke:10.0.1.5`, '1', 'EX', REVOKE_MARKER_TTL_SECONDS);
    expect(tx.incr).toHaveBeenCalledWith(`${ZONE}:config:gen`);
    expect(tx.exec.mock.invocationCallOrder[0]).toBeLessThan(redis.del.mock.invocationCallOrder[0]);
  });

  it('keeps the lease when the transaction is discarded', async () => {
    const store: Record<string, string> = { [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { redis, reader, tx } = buildReadWrite(store);
    tx.result.mockResolvedValueOnce(null);
    await expect(reader.revokeForZone(ZONE, '10.0.1.5')).rejects.toThrow(/revocation for 10\.0\.1\.5 was not queued/);
    expect(redis.del).not.toHaveBeenCalled();
    expect(Object.keys(store)).toEqual([`${ZONE}:dhcp:lease:10.0.1.5`]);
  });

  it('keeps the lease when a command of the transaction fails', async () => {
    const store: Record<string, string> = { [`${ZONE}:dhcp:lease:10.0.1.5`]: lease('10.0.1.5') };
    const { redis, reader, tx } = buildReadWrite(store);
    tx.result.mockResolvedValueOnce([
      [new Error('READONLY'), null],
      [null, 1],
    ]);
    await expect(reader.revokeForZone(ZONE, '10.0.1.5')).rejects.toThrow(/was not queued/);
    expect(redis.del).not.toHaveBeenCalled();
    expect(Object.keys(store)).toEqual([`${ZONE}:dhcp:lease:10.0.1.5`]);
  });
});
