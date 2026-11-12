import { Prisma } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { isLockTimeout, isPoolTimeout, isTransactionConflict, isTransactionTimeout } from '../transaction-retry';

// adapter-pg's shape for a 40001: mapped kind, SQLSTATE in `originalCode`, no `code`
const adapterWriteConflict = () =>
  Object.assign(new Error('TransactionWriteConflict'), {
    name: 'DriverAdapterError',
    cause: {
      kind: 'TransactionWriteConflict',
      originalCode: '40001',
      originalMessage: 'could not serialize access due to read/write dependencies among transactions',
    },
  });

describe('isTransactionConflict', () => {
  it('classifies a mapped serialization failure (P2034)', () => {
    expect(
      isTransactionConflict(
        new Prisma.PrismaClientKnownRequestError('serialization', { code: 'P2034', clientVersion: 'x' }),
      ),
    ).toBe(true);
  });

  it('retries a commit-time DriverAdapterError write conflict and then succeeds', () => {
    expect(isTransactionConflict(adapterWriteConflict())).toBe(true);
  });

  it('maps a persistent commit-time DriverAdapterError write conflict to a retryable conflict', () => {
    expect(isTransactionConflict(adapterWriteConflict())).toBe(true);
  });

  it('maps a raw-query write conflict wrapped by Prisma (P2010 around a DriverAdapterError) to a conflict', () => {
    expect(
      isTransactionConflict(
        new Prisma.PrismaClientKnownRequestError('Raw query failed. Code: `40001`.', {
          code: 'P2010',
          meta: { driverAdapterError: adapterWriteConflict() },
          clientVersion: 'x',
        }),
      ),
    ).toBe(true);
  });

  it('classifies a raw-query serialization failure (P2010 / 40001)', () => {
    expect(
      isTransactionConflict(
        new Prisma.PrismaClientKnownRequestError('Raw query failed. Code: `40001`.', {
          code: 'P2010',
          meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { code: '40001' } } },
          clientVersion: 'x',
        }),
      ),
    ).toBe(true);
  });

  it('classifies a deadlock (40P01) surfaced as a bare DriverAdapterError', () => {
    expect(
      isTransactionConflict(
        Object.assign(new Error('deadlock detected'), {
          name: 'DriverAdapterError',
          cause: { kind: 'postgres', code: '40P01', originalCode: '40P01' },
        }),
      ),
    ).toBe(true);
  });

  it('does not classify an ordinary error', () => {
    expect(isTransactionConflict(new Error('boom'))).toBe(false);
    expect(isTransactionConflict(null)).toBe(false);
  });
});

describe('isLockTimeout', () => {
  it('classifies SQLSTATE 55P03 on the adapter cause', () => {
    expect(
      isLockTimeout(
        Object.assign(new Error('canceling statement due to lock timeout'), {
          name: 'DriverAdapterError',
          cause: { kind: 'postgres', code: '55P03', originalCode: '55P03' },
        }),
      ),
    ).toBe(true);
  });

  it('does not classify other errors', () => {
    expect(isLockTimeout(adapterWriteConflict())).toBe(false);
    expect(isLockTimeout(new Error('boom'))).toBe(false);
  });
});

describe('isTransactionTimeout / isPoolTimeout', () => {
  it('classifies P2028 and P2024', () => {
    expect(
      isTransactionTimeout(
        new Prisma.PrismaClientKnownRequestError('Transaction timeout', { code: 'P2028', clientVersion: 'x' }),
      ),
    ).toBe(true);
    expect(
      isPoolTimeout(
        new Prisma.PrismaClientKnownRequestError('Pool timeout', { code: 'P2024', clientVersion: 'x' }),
      ),
    ).toBe(true);
  });
});
