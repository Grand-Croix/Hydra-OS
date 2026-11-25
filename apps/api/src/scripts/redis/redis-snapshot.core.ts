import Redis from 'ioredis';
import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { createRedisConnectionConfig } from '../../common/redis/redis.config';

export const SNAPSHOT_FORMAT = 'brokkr-redis-snapshot';
export const SNAPSHOT_VERSION = 1;

const HeaderSchema = z.object({
  format: z.literal(SNAPSHOT_FORMAT),
  version: z.literal(SNAPSHOT_VERSION),
  dumpedAt: z.number().int().positive(),
  redisVersion: z.string(),
});

const RecordSchema = z.object({
  k: z.string(),
  t: z.number().int(),
  v: z.string(),
});

const TrailerSchema = z.object({
  keys: z.number().int().nonnegative(),
});

export type SnapshotHeader = z.infer<typeof HeaderSchema>;

export type SnapshotRecord = {
  key: Buffer;
  pttl: number;
  value: Buffer;
};

export function encodeHeader(header: SnapshotHeader): string {
  return JSON.stringify(header);
}

export function encodeRecord(record: SnapshotRecord): string {
  return JSON.stringify({ k: record.key.toString('base64'), t: record.pttl, v: record.value.toString('base64') });
}

export function encodeTrailer(keys: number): string {
  return JSON.stringify({ keys });
}

export function decodeHeader(line: string): SnapshotHeader {
  return HeaderSchema.parse(JSON.parse(line));
}

export type DecodedLine = { kind: 'record'; record: SnapshotRecord } | { kind: 'trailer'; keys: number };

export function decodeLine(line: string): DecodedLine {
  const parsed: unknown = JSON.parse(line);
  const record = RecordSchema.safeParse(parsed);
  if (record.success) {
    return {
      kind: 'record',
      record: {
        key: Buffer.from(record.data.k, 'base64'),
        pttl: record.data.t,
        value: Buffer.from(record.data.v, 'base64'),
      },
    };
  }
  return { kind: 'trailer', keys: TrailerSchema.parse(parsed).keys };
}

export function restoreExpiry(pttl: number, dumpedAt: number, now: number): number | null {
  if (pttl < 0) return 0;
  const expiresAt = dumpedAt + pttl;
  return expiresAt > now ? expiresAt : null;
}

export async function connectRedis(url: string | undefined): Promise<Redis> {
  const config = createRedisConnectionConfig({
    redisUrl: url,
    redisCaCert: process.env.REDIS_CA_CERT,
    nodeTlsRejectUnauthorized: process.env.NODE_TLS_REJECT_UNAUTHORIZED,
  });
  if (!config) throw new Error('REDIS_URL is required');
  const redis = new Redis(config.url, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    ...(config.tls ? { tls: config.tls } : {}),
  });
  await redis.connect();
  return redis;
}

export async function redisVersion(redis: Redis): Promise<string> {
  const info = await redis.info('server');
  return /^redis_version:(\S+)/m.exec(info)?.[1] ?? 'unknown';
}

type DumpSource = {
  scanBufferStream(options: { count: number }): AsyncIterable<unknown>;
  pipeline(): {
    dumpBuffer(key: Buffer): unknown;
    pttl(key: Buffer): unknown;
    exec(): Promise<[Error | null, unknown][] | null>;
  };
};

export async function* dumpRecords(redis: DumpSource, batchSize: number): AsyncGenerator<SnapshotRecord> {
  const stream = redis.scanBufferStream({ count: batchSize });
  for await (const keys of stream) {
    const batch = z.array(z.instanceof(Buffer)).parse(keys);
    if (batch.length === 0) continue;
    const pipeline = redis.pipeline();
    for (const key of batch) {
      pipeline.dumpBuffer(key);
      pipeline.pttl(key);
    }
    const results = (await pipeline.exec()) ?? [];
    for (let i = 0; i < batch.length; i++) {
      const [dumpErr, value] = results[i * 2] ?? [];
      const [ttlErr, pttl] = results[i * 2 + 1] ?? [];
      if (dumpErr) throw dumpErr;
      if (ttlErr) throw ttlErr;
      if (!Buffer.isBuffer(value) || typeof pttl !== 'number' || pttl === -2) continue;
      yield { key: batch[i], pttl, value };
    }
  }
}

export type RestoreStats = { restored: number; expired: number };

export async function restoreRecords(
  redis: Pick<Redis, 'pipeline'>,
  records: SnapshotRecord[],
  dumpedAt: number,
  now: number,
): Promise<RestoreStats> {
  const pipeline = redis.pipeline();
  let restored = 0;
  let expired = 0;
  for (const record of records) {
    const expiry = restoreExpiry(record.pttl, dumpedAt, now);
    if (expiry === null) {
      expired++;
      continue;
    }
    if (expiry === 0) {
      pipeline.restore(record.key, 0, record.value, 'REPLACE');
    } else {
      pipeline.restore(record.key, expiry, record.value, 'REPLACE', 'ABSTTL');
    }
    restored++;
  }
  if (restored > 0) {
    const results = (await pipeline.exec()) ?? [];
    const failure = results.find(([err]) => err);
    if (failure?.[0]) throw failure[0];
  }
  return { restored, expired };
}
