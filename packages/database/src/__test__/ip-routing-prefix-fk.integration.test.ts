// Proves the shipped routing-prefix FK migration resolves each stored CIDR to the right live prefix: the old
// column is dropped after the lookup, so a wrong match can't be recovered. Each case restores the old column first.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPrismaClient, Prisma, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261106000000_ip_routing_prefix_fk/migration.sql', import.meta.url),
  'utf8',
);

const RUN = `routing-fk-${Date.now().toString(36)}`;

class Rollback extends Error {}

type Tx = Prisma.TransactionClient;

// 40P01 (deadlock) is transient, not a defect — retry. Prisma+pg report a raw query's SQLSTATE as P2010, the
// code under meta.code or meta.driverAdapterError.cause (originalCode/code when unmapped), per transaction-retry.ts.
function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isDeadlockError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2010') return false;
  const cause = field(error.meta?.driverAdapterError, 'cause');
  return error.meta?.code === '40P01' || field(cause, 'originalCode') === '40P01' || field(cause, 'code') === '40P01';
}

// This DDL takes an ACCESS EXCLUSIVE lock on "IpAddress"; CI's concurrent turbo test run shares one Postgres
// service, so another suite can deadlock against it. A savepoint lets a retry continue the same outer transaction.
async function executeDdlWithDeadlockRetry(
  tx: Tx,
  sql: string,
  { maxAttempts = 3, baseDelayMs = 100 }: { maxAttempts?: number; baseDelayMs?: number } = {},
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    await tx.$executeRawUnsafe('SAVEPOINT ddl_deadlock_retry');
    try {
      await tx.$executeRawUnsafe(sql);
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT ddl_deadlock_retry');
      return;
    } catch (error) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT ddl_deadlock_retry');
      if (attempt >= maxAttempts || !isDeadlockError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)));
    }
  }
}

async function insertId(tx: Tx, sql: string, ...params: unknown[]): Promise<string> {
  const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(sql, ...params);
  return rows[0]!.id;
}

async function restoreCidrColumn(tx: Tx): Promise<void> {
  await executeDdlWithDeadlockRetry(
    tx,
    `ALTER TABLE "IpAddress" DROP CONSTRAINT "IpAddress_routingPrefixId_fkey";
     DROP INDEX "IpAddress_routingPrefixId_idx";
     ALTER TABLE "IpAddress" DROP COLUMN "routingPrefixId", ADD COLUMN "routingPrefix" cidr`,
  );
}

async function org(tx: Tx, name: string): Promise<string> {
  const created = await tx.organization.create({ data: { name: `${RUN}-${name}`, tenantType: 'DemandCustomer' } });
  return created.id;
}

function prefix(tx: Tx, cidr: string, organizationId: string, vrfId: string | null, deleted = false) {
  return insertId(
    tx,
    `INSERT INTO "Prefix" ("id", "prefix", "organizationId", "vrfId", "deletedAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1::cidr, $2, $3, CASE WHEN $4 THEN now() END, now()) RETURNING id`,
    cidr,
    organizationId,
    vrfId,
    deleted,
  );
}

function ip(tx: Tx, address: string, organizationId: string, vrfId: string | null, routingPrefix: string) {
  return insertId(
    tx,
    `INSERT INTO "IpAddress" ("id", "address", "organizationId", "vrfId", "routingPrefix", "updatedAt")
     VALUES (gen_random_uuid()::text, $1::inet, $2, $3, $4::cidr, now()) RETURNING id`,
    address,
    organizationId,
    vrfId,
    routingPrefix,
  );
}

async function routingPrefixIds(tx: Tx, ids: string[]): Promise<Record<string, string | null>> {
  const rows = await tx.$queryRawUnsafe<Array<{ id: string; routingPrefixId: string | null }>>(
    `SELECT id, "routingPrefixId" FROM "IpAddress" WHERE id = ANY($1::text[])`,
    ids,
  );
  return Object.fromEntries(rows.map((row) => [row.id, row.routingPrefixId]));
}

async function inRolledBackTx(prisma: PrismaClient, body: (tx: Tx) => Promise<void>): Promise<void> {
  await prisma
    .$transaction(async (tx) => {
      await body(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

const deadlockError = (meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('Raw query failed. Code: `40P01`. Message: `deadlock detected`', {
    code: 'P2010',
    clientVersion: 'test',
    meta: { code: '40P01', ...meta },
  });

// Runs with no DATABASE_URL (the suite below is skipped without one): a fake `tx` stands in for the Prisma
// transaction client, so this covers the retry/backoff/propagation behaviour without a live Postgres.
describe('executeDdlWithDeadlockRetry', () => {
  function fakeTx(executeRawUnsafe: (sql: string) => Promise<unknown>): Tx {
    return { $executeRawUnsafe: vi.fn(executeRawUnsafe) } as unknown as Tx;
  }

  it('recognizes a simulated 40P01 wrapped in P2010 meta.code, and rejects unrelated errors', () => {
    expect(isDeadlockError(deadlockError())).toBe(true);
    expect(isDeadlockError(deadlockError({ driverAdapterError: { cause: { originalCode: '40P01' } } }))).toBe(true);
    expect(
      isDeadlockError(new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: 'test' })),
    ).toBe(false);
    expect(isDeadlockError(new Error('boom'))).toBe(false);
  });

  it('retries a simulated deadlock via SAVEPOINT and succeeds once the DDL stops failing', async () => {
    let ddlAttempts = 0;
    const calls: string[] = [];
    const tx = fakeTx(async (sql) => {
      calls.push(sql);
      if (sql === 'THE DDL') {
        ddlAttempts += 1;
        if (ddlAttempts < 3) throw deadlockError();
      }
      return undefined;
    });

    await executeDdlWithDeadlockRetry(tx, 'THE DDL', { maxAttempts: 3, baseDelayMs: 1 });

    expect(ddlAttempts).toBe(3);
    // savepoint/rollback bracket each failed attempt; the final attempt is released, not rolled back
    expect(calls).toEqual([
      'SAVEPOINT ddl_deadlock_retry',
      'THE DDL',
      'ROLLBACK TO SAVEPOINT ddl_deadlock_retry',
      'SAVEPOINT ddl_deadlock_retry',
      'THE DDL',
      'ROLLBACK TO SAVEPOINT ddl_deadlock_retry',
      'SAVEPOINT ddl_deadlock_retry',
      'THE DDL',
      'RELEASE SAVEPOINT ddl_deadlock_retry',
    ]);
  });

  it('does not touch the DDL call or add a savepoint round-trip on the first-try success path', async () => {
    const calls: string[] = [];
    const tx = fakeTx(async (sql) => {
      calls.push(sql);
      return undefined;
    });

    await executeDdlWithDeadlockRetry(tx, 'THE DDL');

    expect(calls).toEqual(['SAVEPOINT ddl_deadlock_retry', 'THE DDL', 'RELEASE SAVEPOINT ddl_deadlock_retry']);
  });

  it('propagates a real (non-deadlock) error immediately, without burning the retry budget', async () => {
    const tx = fakeTx(async (sql) => {
      if (sql === 'THE DDL')
        throw new Prisma.PrismaClientKnownRequestError('nope', { code: 'P2002', clientVersion: 'test' });
      return undefined;
    });

    await expect(executeDdlWithDeadlockRetry(tx, 'THE DDL', { maxAttempts: 3, baseDelayMs: 1 })).rejects.toThrow(
      'nope',
    );
  });

  it('lets a deadlock that never clears propagate once the retry budget is exhausted', async () => {
    const tx = fakeTx(async (sql) => {
      if (sql === 'THE DDL') throw deadlockError();
      return undefined;
    });

    await expect(executeDdlWithDeadlockRetry(tx, 'THE DDL', { maxAttempts: 2, baseDelayMs: 1 })).rejects.toThrow(
      'deadlock detected',
    );
  });
});

describe.skipIf(!connectionString)('ip routing prefix fk migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("points each destination at its organization's prefix, preferring the IP's VRF, and never another tenant's", async () => {
    let resolved: Record<string, string | null> = {};
    let expected: Record<string, string | null> = {};

    await inRolledBackTx(prisma, async (tx) => {
      await restoreCidrColumn(tx);
      const own = await org(tx, 'own');
      const other = await org(tx, 'other');
      const vrf = (await tx.vrf.create({ data: { name: `${RUN}-vrf`, organizationId: own } })).id;
      await prefix(tx, '10.0.8.0/22', own, null);
      const ownInVrf = await prefix(tx, '10.0.8.0/22', own, vrf);
      await prefix(tx, '10.30.0.0/24', other, null);
      const routed = await ip(tx, '10.0.200.1/24', own, vrf, '10.0.8.0/22');
      const crossTenant = await ip(tx, '10.0.200.2/24', own, vrf, '10.30.0.0/24');

      await executeDdlWithDeadlockRetry(tx, MIGRATION_SQL);

      resolved = await routingPrefixIds(tx, [routed, crossTenant]);
      expected = { [routed]: ownInVrf, [crossTenant]: null };
    });

    expect(Object.keys(expected)).toHaveLength(2);
    expect(resolved).toEqual(expected);
  });

  it('skips a soft-deleted same-VRF prefix in favour of the live VRF-less twin', async () => {
    let resolved: Record<string, string | null> = {};
    let expected: Record<string, string | null> = {};

    await inRolledBackTx(prisma, async (tx) => {
      await restoreCidrColumn(tx);
      const own = await org(tx, 'deleted');
      const vrf = (await tx.vrf.create({ data: { name: `${RUN}-vrf-deleted`, organizationId: own } })).id;
      await prefix(tx, '10.0.8.0/22', own, vrf, true);
      const liveTwin = await prefix(tx, '10.0.8.0/22', own, null);
      const routed = await ip(tx, '10.0.200.1/24', own, vrf, '10.0.8.0/22');

      await executeDdlWithDeadlockRetry(tx, MIGRATION_SQL);

      resolved = await routingPrefixIds(tx, [routed]);
      expected = { [routed]: liveTwin };
    });

    expect(Object.keys(expected)).toHaveLength(1);
    expect(resolved).toEqual(expected);
  });
});
