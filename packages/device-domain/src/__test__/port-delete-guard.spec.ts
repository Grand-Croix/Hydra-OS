import { CableTerminationType, Prisma } from '@repo/database';
import { sleep } from '@repo/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteWithoutCableEnds } from '../port-delete-guard';

vi.mock('@repo/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@repo/utils')>()),
  sleep: vi.fn(() => Promise.resolve()),
}));

const serializationFailure = () =>
  new Prisma.PrismaClientKnownRequestError('could not serialize access', { code: 'P2034', clientVersion: 'test' });

describe('deleteWithoutCableEnds', () => {
  const cableTermination = { findFirst: vi.fn() };
  const tx = { cableTermination };
  const client = { $transaction: vi.fn() };
  const deletePorts = vi.fn();
  const refusals = { cabled: () => new Error('cabled'), raced: () => new Error('raced') };

  beforeEach(() => {
    vi.resetAllMocks();
    client.$transaction.mockImplementation((run: (client: typeof tx) => Promise<unknown>) => run(tx));
  });

  const run = () =>
    deleteWithoutCableEnds(client, CableTerminationType.POWER_PORT, ['pp-1'], deletePorts, refusals);

  it('deletes free ports in a serializable transaction and returns what the delete returns', async () => {
    cableTermination.findFirst.mockResolvedValue(null);
    deletePorts.mockResolvedValue(['dev-1']);

    await expect(run()).resolves.toEqual(['dev-1']);

    expect(client.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    expect(deletePorts).toHaveBeenCalledWith(tx);
  });

  it('refuses a port that hosts a cable end without deleting it', async () => {
    cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

    await expect(run()).rejects.toThrow('cabled');

    expect(deletePorts).not.toHaveBeenCalled();
  });

  it('retries a serialization failure and refuses once the racing cable is visible', async () => {
    client.$transaction.mockRejectedValueOnce(serializationFailure());
    cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

    await expect(run()).rejects.toThrow('cabled');

    expect(client.$transaction).toHaveBeenCalledTimes(2);
  });

  it('retries a raw-query serialization failure reported by the pg driver adapter', async () => {
    client.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('raw query failed', {
        code: 'P2010',
        clientVersion: 'test',
        meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode: '40001' } } },
      }),
    );
    cableTermination.findFirst.mockResolvedValue(null);
    deletePorts.mockResolvedValue(['dev-1']);

    await expect(run()).resolves.toEqual(['dev-1']);

    expect(client.$transaction).toHaveBeenCalledTimes(2);
  });

  it('backs off between retries and refuses as raced once they run out', async () => {
    client.$transaction.mockRejectedValue(serializationFailure());

    await expect(run()).rejects.toThrow('raced');

    expect(client.$transaction).toHaveBeenCalledTimes(4);
    expect(vi.mocked(sleep).mock.calls).toEqual([[50], [100], [200]]);
  });

  it('rethrows a failure that is not a serialization failure without retrying', async () => {
    client.$transaction.mockRejectedValue(new Error('connection lost'));

    await expect(run()).rejects.toThrow('connection lost');

    expect(client.$transaction).toHaveBeenCalledTimes(1);
  });
});
