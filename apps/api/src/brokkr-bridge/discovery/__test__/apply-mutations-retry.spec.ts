import { Prisma } from '@repo/database';
import type { LoggerService } from 'src/logger/logger.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';

const silentLogger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
} as unknown as LoggerService;

const DEVICE_ID = 'device-uuid-1';

// adapter-pg's shape for a 40001 raised at COMMIT: mapped kind, SQLSTATE in `originalCode`, no `code`
const adapterWriteConflict = () =>
  Object.assign(new Error('TransactionWriteConflict'), {
    name: 'DriverAdapterError',
    cause: {
      kind: 'TransactionWriteConflict',
      originalCode: '40001',
      originalMessage: 'could not serialize access due to read/write dependencies among transactions',
    },
  });

describe('applyMutations — retryable transaction failures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retries a commit-time DriverAdapterError write conflict and then succeeds', async () => {
    const tx = { device: { update: vi.fn() } };
    const $transaction = vi
      .fn<(cb: (t: typeof tx) => Promise<unknown>) => Promise<unknown>>()
      .mockRejectedValueOnce(adapterWriteConflict())
      .mockImplementationOnce(async (cb) => cb(tx));
    const prisma = { $transaction } as unknown as PrismaClient;

    const result = await applyMutations(prisma, DEVICE_ID, { deviceUpdate: { nickname: 'seen' } }, silentLogger);

    expect(result.attempts).toBe(2);
    expect(tx.device.update).toHaveBeenCalledTimes(1);
  });

  it('retries a pool timeout (P2024)', async () => {
    const tx = { device: { update: vi.fn() } };
    const $transaction = vi
      .fn<(cb: (t: typeof tx) => Promise<unknown>) => Promise<unknown>>()
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('pool timeout', { code: 'P2024', clientVersion: 'x' }),
      )
      .mockImplementationOnce(async (cb) => cb(tx));
    const prisma = { $transaction } as unknown as PrismaClient;

    const result = await applyMutations(prisma, DEVICE_ID, { deviceUpdate: { nickname: 'seen' } }, silentLogger);

    expect(result.attempts).toBe(2);
  });

  it('does not retry an ordinary failure', async () => {
    const $transaction = vi.fn().mockRejectedValue(new Error('boom'));
    const prisma = { $transaction } as unknown as PrismaClient;

    await expect(applyMutations(prisma, DEVICE_ID, {}, silentLogger)).rejects.toThrow('boom');
    expect($transaction).toHaveBeenCalledTimes(1);
  });
});
