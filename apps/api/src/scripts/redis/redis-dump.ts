import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { getErrorMessage } from '../../common/error-utils';
import {
  connectRedis,
  dumpRecords,
  encodeHeader,
  encodeRecord,
  encodeTrailer,
  redisVersion,
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
} from './redis-snapshot.core';

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    'batch-size': { type: 'string', default: '500' },
  },
  strict: true,
});

const BATCH_SIZE = Number.parseInt(args['batch-size'] ?? '500', 10);
const REDIS_URL = process.env.REDIS_URL;

async function write(line: string): Promise<void> {
  if (!process.stdout.write(`${line}\n`)) await once(process.stdout, 'drain');
}

async function main(): Promise<void> {
  if (!Number.isInteger(BATCH_SIZE) || BATCH_SIZE < 1) throw new Error('--batch-size must be a positive integer');

  const redis = await connectRedis(REDIS_URL);
  try {
    await write(
      encodeHeader({
        format: SNAPSHOT_FORMAT,
        version: SNAPSHOT_VERSION,
        dumpedAt: Date.now(),
        redisVersion: await redisVersion(redis),
      }),
    );
    let keys = 0;
    for await (const record of dumpRecords(redis, BATCH_SIZE)) {
      await write(encodeRecord(record));
      keys++;
    }
    await write(encodeTrailer(keys));
    console.error(`Dumped ${keys} keys`);
  } finally {
    await redis.quit();
  }
}

main().catch((error) => {
  console.error(`ERROR: redis dump failed: ${getErrorMessage(error)}`);
  process.exit(1);
});
