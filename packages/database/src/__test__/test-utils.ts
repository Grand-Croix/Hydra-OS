import type { PrismaClient } from '../index.js';

export const PG_UNIQUE_VIOLATION = '23505';
export const PG_CHECK_VIOLATION = '23514';

export function rec(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? { ...v } : {};
}

export function extractPgErrorCode(error: unknown): string | null {
  const errObj = rec(error);
  const cause = rec(errObj.cause);
  return typeof cause.code === 'string' ? cause.code : typeof errObj.code === 'string' ? errObj.code : null;
}

class Rollback extends Error {}

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export async function rolledBack(prisma: PrismaClient, body: (tx: Tx) => Promise<void>): Promise<void> {
  await prisma
    .$transaction(async (tx) => {
      await body(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}
