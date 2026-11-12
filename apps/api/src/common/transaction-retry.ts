import { Prisma } from '@repo/database';

const TX_CONFLICT_PG_CODES = new Set(['40001', '40P01']);

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isConflictPgCode(value: unknown): boolean {
  return typeof value === 'string' && TX_CONFLICT_PG_CODES.has(value);
}

// adapter-pg keeps the SQLSTATE in `cause.originalCode`; only an unmapped one (kind `postgres`, e.g. 40P01) also
// sets `cause.code`. A 40001 maps to kind TransactionWriteConflict.
function isConflictCause(cause: unknown): boolean {
  return (
    field(cause, 'kind') === 'TransactionWriteConflict' ||
    isConflictPgCode(field(cause, 'originalCode')) ||
    isConflictPgCode(field(cause, 'code'))
  );
}

// Prisma maps only a model call's 40001 to P2034. A raw query's conflict arrives as P2010 wrapping the adapter
// error; a model call's 40P01, and any conflict raised at COMMIT, as the bare DriverAdapterError.
export function isTransactionConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') return true;
    const meta = error.meta;
    return isConflictPgCode(meta?.code) || isConflictCause(field(meta?.driverAdapterError, 'cause'));
  }
  return field(error, 'name') === 'DriverAdapterError' && isConflictCause(field(error, 'cause'));
}

// SQLSTATE 55P03: a statement gave up waiting for a row lock under `lock_timeout`; same wrapping as above
export function isLockTimeout(error: unknown): boolean {
  const cause =
    error instanceof Prisma.PrismaClientKnownRequestError
      ? field(error.meta?.driverAdapterError, 'cause')
      : field(error, 'name') === 'DriverAdapterError'
        ? field(error, 'cause')
        : undefined;
  return field(cause, 'code') === '55P03';
}

// P2028: the interactive/batch transaction expired or could not get a pooled connection within maxWait
export function isTransactionTimeout(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2028';
}

export function isPoolTimeout(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2024';
}
