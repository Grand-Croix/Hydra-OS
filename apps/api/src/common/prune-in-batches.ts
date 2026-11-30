import type { Prisma } from '@repo/database';
import type { PrismaClient } from 'src/prisma/prisma.client';

export interface PruneResult {
  deleted: number;
  remaining: number;
}

export interface PruneInBatchesOptions {
  /** Quoted table name, e.g. Prisma.sql`"EventLog"`. */
  table: Prisma.Sql;
  /** WHERE clause selecting the expired rows, e.g. Prisma.sql`"createdAt" < ${cutoff}`. */
  predicate: Prisma.Sql;
  batchSize: number;
  maxBatches: number;
  /** Counts expired rows left once maxBatches is hit; not called when a batch comes back short. */
  countRemaining: () => Promise<number>;
}

// Deliberate tier drop: batching bounds lock duration and table bloat, and hand-written SQL is what lets the
// schema test EXPLAIN the exact statement that ships on this destructive path.
export async function pruneInBatches(
  prisma: PrismaClient,
  { table, predicate, batchSize, maxBatches, countRemaining }: PruneInBatchesOptions,
): Promise<PruneResult> {
  let deleted = 0;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const removed = await prisma.$executeRaw`
      DELETE FROM ${table}
      WHERE id IN (SELECT id FROM ${table} WHERE ${predicate} LIMIT ${batchSize})
    `;
    deleted += removed;
    // Known limit of running unlocked: a concurrent replica taking part of the batch also reads as
    // short, so this exits early and reports `remaining: 0` while expired rows are still there.
    if (removed < batchSize) return { deleted, remaining: 0 };
  }

  return { deleted, remaining: await countRemaining() };
}
