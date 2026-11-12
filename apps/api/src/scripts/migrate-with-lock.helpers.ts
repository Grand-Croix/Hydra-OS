import { sleep } from '@repo/utils';
import { spawn } from 'node:child_process';
import type { Client } from 'pg';

export const MIGRATION_LOCK_KEY = 4220161107;

export interface MigrationLockOptions {
  pollMs: number;
  timeoutMs: number;
  log: (message: string) => void;
}

async function tryLock(client: Client): Promise<boolean> {
  const result = await client.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1) AS acquired', [
    MIGRATION_LOCK_KEY,
  ]);
  return result.rows[0]?.acquired === true;
}

// Polls instead of blocking: a session blocked in pg_advisory_lock deadlocks a CREATE INDEX CONCURRENTLY.
export async function withMigrationLock<T>(
  client: Client,
  run: () => Promise<T>,
  options: MigrationLockOptions,
): Promise<T> {
  const deadline = Date.now() + options.timeoutMs;
  let waited = false;
  while (!(await tryLock(client))) {
    if (Date.now() >= deadline) {
      throw new Error(`timed out after ${options.timeoutMs} ms waiting for the migration lock`);
    }
    if (!waited) {
      waited = true;
      options.log('another hub replica holds the migration lock, waiting');
    }
    await sleep(options.pollMs);
  }
  if (waited) options.log('acquired the migration lock');
  try {
    return await run();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
  }
}

export function runCommand(argv: readonly string[]): Promise<number> {
  const [command, ...args] = argv;
  if (command === undefined) return Promise.reject(new Error('usage: migrate-with-lock <command> [args...]'));
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}
