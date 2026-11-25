// Proves the discovery lifecycle reset is a status-gated server.updateMany issued only after the transaction commits.
// Prisma is a mock client whose $transaction hands a recording tx to the callback.
import { ServerLifecycleStatus, TeeCapability } from '@repo/database';
import type { LoggerService } from 'src/logger/logger.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';
import { mergeMutations } from '../merge-mutations';

const DEVICE_ID = 'dev-1';

const fakeLogger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as LoggerService;

const makeHarness = ({ txError }: { txError?: Error } = {}) => {
  const serverUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const txServerUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const deviceUpdate = vi.fn();

  const $transaction = vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
    if (txError) throw txError;
    return cb({
      device: { update: deviceUpdate, findUnique: vi.fn().mockResolvedValue(null) },
      server: { updateMany: txServerUpdateMany },
    });
  });

  return {
    prisma: { $transaction, server: { updateMany: serverUpdateMany } } as unknown as PrismaClient,
    serverUpdateMany,
    txServerUpdateMany,
    deviceUpdate,
  };
};

const gatedResetCalls = (serverUpdateMany: ReturnType<typeof vi.fn>) =>
  serverUpdateMany.mock.calls.filter(
    (call) => (call[0] as { where: { lifecycleStatus?: unknown } }).where.lifecycleStatus !== undefined,
  );

describe('applyMutations — lifecycle reset', () => {
  it('resets after commit through a server.updateMany gated on the reset-from statuses', async () => {
    const { prisma, serverUpdateMany, txServerUpdateMany, deviceUpdate } = makeHarness();

    await applyMutations(prisma, DEVICE_ID, { resetLifecycle: true }, fakeLogger);

    expect(serverUpdateMany).toHaveBeenCalledTimes(1);
    expect(serverUpdateMany).toHaveBeenCalledWith({
      where: {
        deviceId: DEVICE_ID,
        lifecycleStatus: {
          in: [ServerLifecycleStatus.DEPROVISIONING, ServerLifecycleStatus.INVENTORY, ServerLifecycleStatus.OFFLINE],
        },
      },
      data: { lifecycleStatus: ServerLifecycleStatus.INVENTORY },
    });
    expect(gatedResetCalls(txServerUpdateMany)).toHaveLength(0);
    expect(deviceUpdate).not.toHaveBeenCalled();
  });

  it('issues no reset when the transaction fails', async () => {
    const { prisma, serverUpdateMany } = makeHarness({ txError: new Error('commit failed') });

    await expect(applyMutations(prisma, DEVICE_ID, { resetLifecycle: true }, fakeLogger)).rejects.toThrow(
      'commit failed',
    );

    expect(serverUpdateMany).not.toHaveBeenCalled();
  });

  it('issues no gated reset when the mutation does not request one', async () => {
    const { prisma, serverUpdateMany } = makeHarness();

    await applyMutations(prisma, DEVICE_ID, { serverUpdate: { teeCapable: TeeCapability.TRUE } }, fakeLogger);

    expect(gatedResetCalls(serverUpdateMany)).toHaveLength(0);
  });

  it('issues the gated reset once when the request survives a later merge', async () => {
    const { prisma, serverUpdateMany } = makeHarness();
    const merged = mergeMutations(mergeMutations({}, { resetLifecycle: true }), { warnings: ['x'] });

    await applyMutations(prisma, DEVICE_ID, merged, fakeLogger);

    expect(gatedResetCalls(serverUpdateMany)).toHaveLength(1);
  });
});
