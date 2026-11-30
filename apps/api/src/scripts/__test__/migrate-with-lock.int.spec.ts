// proves the migration lock serializes replicas without deadlocking a CREATE INDEX CONCURRENTLY.
// needs Postgres from DATABASE_URL or E2E_DATABASE_SERVER_URL, else starts one in Docker.
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../__test__/fresh-database';
import { MIGRATION_LOCK_KEY, runCommand, withMigrationLock } from '../migrate-with-lock.helpers';

const FAST = { pollMs: 50, timeoutMs: 30_000, log: () => undefined };

describe.sequential('withMigrationLock (integration)', () => {
  let database: FreshDatabase;
  const clients: pg.Client[] = [];

  async function connect(): Promise<pg.Client> {
    const client = new pg.Client({ connectionString: database.url });
    await client.connect();
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_migrate_lock');
  }, 180_000);

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.end().catch(() => undefined)));
  });

  afterAll(async () => {
    await database?.drop();
  }, 60_000);

  it('runs one replica at a time', async () => {
    const events: string[] = [];
    const replica = async (name: string): Promise<void> => {
      const client = await connect();
      await withMigrationLock(
        client,
        async () => {
          events.push(`${name}:start`);
          await new Promise((resolve) => setTimeout(resolve, 300));
          events.push(`${name}:end`);
        },
        FAST,
      );
    };

    await Promise.all([replica('a'), replica('b'), replica('c')]);

    expect(events).toHaveLength(6);
    for (let i = 0; i < events.length; i += 2) {
      expect(events[i]?.replace(':start', '')).toBe(events[i + 1]?.replace(':end', ''));
    }
  });

  it('lets a CREATE INDEX CONCURRENTLY finish while other replicas wait', async () => {
    const setup = await connect();
    await setup.query('CREATE TABLE lock_cic (id int PRIMARY KEY, a int NOT NULL)');
    await setup.query('INSERT INTO lock_cic SELECT g, g FROM generate_series(1, 200000) g');
    const logs: string[] = [];

    const replica = async (): Promise<void> => {
      const client = await connect();
      await withMigrationLock(
        client,
        async () => {
          await client.query('CREATE INDEX CONCURRENTLY IF NOT EXISTS lock_cic_a_idx ON lock_cic (a)');
        },
        { ...FAST, log: (message) => logs.push(message) },
      );
    };

    await Promise.all([replica(), replica(), replica()]);

    const index = await setup.query<{ valid: boolean }>(
      "SELECT i.indisvalid AS valid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname = 'lock_cic_a_idx'",
    );
    expect(index.rows).toEqual([{ valid: true }]);
    expect(logs).toContain('another hub replica holds the migration lock, waiting');
  });

  it('returns the run result and releases the lock, also when the run throws', async () => {
    const client = await connect();
    const other = await connect();

    await expect(withMigrationLock(client, () => Promise.resolve(3), FAST)).resolves.toBe(3);
    await expect(withMigrationLock(client, () => Promise.reject(new Error('boom')), FAST)).rejects.toThrow('boom');

    const result = await other.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1) AS acquired', [
      MIGRATION_LOCK_KEY,
    ]);
    expect(result.rows[0]?.acquired).toBe(true);
  });

  it('passes the exit code of a failing command through and releases the lock', async () => {
    const client = await connect();
    const other = await connect();

    await expect(withMigrationLock(client, () => runCommand(['sh', '-c', 'exit 3']), FAST)).resolves.toBe(3);
    await expect(withMigrationLock(client, () => runCommand(['sh', '-c', 'exit 0']), FAST)).resolves.toBe(0);

    const result = await other.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1) AS acquired', [
      MIGRATION_LOCK_KEY,
    ]);
    expect(result.rows[0]?.acquired).toBe(true);
  });

  it('gives up when another session keeps the lock past the deadline', async () => {
    const holder = await connect();
    const waiter = await connect();
    await holder.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    let ran = false;

    await expect(
      withMigrationLock(
        waiter,
        () => {
          ran = true;
          return Promise.resolve();
        },
        { ...FAST, timeoutMs: 300 },
      ),
    ).rejects.toThrow(/timed out after 300 ms/);
    expect(ran).toBe(false);
  });
});
