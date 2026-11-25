import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { getErrorMessage } from '../../common/error-utils';
import {
  connectRedis,
  decodeHeader,
  decodeLine,
  restoreRecords,
  type SnapshotHeader,
  type SnapshotRecord,
} from './redis-snapshot.core';

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    'redis-url': { type: 'string' },
    'batch-size': { type: 'string', default: '500' },
    'allow-non-empty': { type: 'boolean', default: false },
  },
  strict: true,
});

const REDIS_URL = args['redis-url'];
const BATCH_SIZE = Number.parseInt(args['batch-size'] ?? '500', 10);

async function main(): Promise<void> {
  if (!REDIS_URL) {
    throw new Error(
      'Usage: restic dump <snapshot> <file> | npx tsx redis-restore.ts --redis-url <url> [--allow-non-empty] [--batch-size <n>]',
    );
  }
  if (!Number.isInteger(BATCH_SIZE) || BATCH_SIZE < 1) throw new Error('--batch-size must be a positive integer');

  const redis = await connectRedis(REDIS_URL);
  try {
    const existing = await redis.dbsize();
    if (existing > 0 && !args['allow-non-empty']) {
      throw new Error(`target has ${existing} keys; pass --allow-non-empty to overwrite matching keys`);
    }

    let header: SnapshotHeader | null = null;
    let trailerKeys: number | null = null;
    let seen = 0;
    let restored = 0;
    let expired = 0;
    let batch: SnapshotRecord[] = [];

    const flush = async (dumpedAt: number) => {
      const stats = await restoreRecords(redis, batch, dumpedAt, Date.now());
      restored += stats.restored;
      expired += stats.expired;
      batch = [];
    };

    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (line === '') continue;
      if (!header) {
        header = decodeHeader(line);
        continue;
      }
      if (trailerKeys !== null) throw new Error('data after trailer');
      const decoded = decodeLine(line);
      if (decoded.kind === 'trailer') {
        trailerKeys = decoded.keys;
        continue;
      }
      batch.push(decoded.record);
      seen++;
      if (batch.length >= BATCH_SIZE) await flush(header.dumpedAt);
    }

    if (!header) throw new Error('snapshot is empty');
    if (trailerKeys === null) throw new Error(`snapshot is truncated after ${seen} keys`);
    if (trailerKeys !== seen) throw new Error(`snapshot trailer says ${trailerKeys} keys, read ${seen}`);
    await flush(header.dumpedAt);
    console.error(`Restored ${restored} keys, skipped ${expired} expired (dumped from redis ${header.redisVersion})`);
  } finally {
    await redis.quit();
  }
}

main().catch((error) => {
  console.error(`ERROR: redis restore failed: ${getErrorMessage(error)}`);
  process.exit(1);
});
