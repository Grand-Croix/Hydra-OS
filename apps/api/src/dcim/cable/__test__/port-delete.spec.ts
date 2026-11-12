import { ConflictException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, Prisma } from '@repo/database';
import { CABLED_PORT_DELETE_MESSAGE, PORT_DELETE_RACE_MESSAGE } from '@repo/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteUncabledPorts } from '../port-delete';

describe('deleteUncabledPorts', () => {
  const cableTermination = { findFirst: vi.fn() };
  const client = { cableTermination, $transaction: vi.fn() };
  const deletePorts = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    client.$transaction.mockImplementation((run: (tx: typeof client) => Promise<unknown>) => run(client));
    ActiveRecordRegistry.configureForTest(client, null);
  });

  it('deletes free ports in a serializable transaction and returns what the delete returns', async () => {
    cableTermination.findFirst.mockResolvedValue(null);
    deletePorts.mockResolvedValue(['dev-1']);

    await expect(deleteUncabledPorts(CableTerminationType.POWER_PORT, ['pp-1'], deletePorts)).resolves.toEqual([
      'dev-1',
    ]);

    expect(client.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    expect(deletePorts).toHaveBeenCalledWith(client);
  });

  it('refuses a port that hosts a cable end without deleting it', async () => {
    cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

    await expect(deleteUncabledPorts(CableTerminationType.POWER_PORT, ['pp-1'], deletePorts)).rejects.toThrow(
      new ConflictException(CABLED_PORT_DELETE_MESSAGE),
    );

    expect(deletePorts).not.toHaveBeenCalled();
  });

  it('reports serialization failures that outlast the retries as a retryable conflict, not a cable', async () => {
    client.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('could not serialize access', { code: 'P2034', clientVersion: 'test' }),
    );

    await expect(deleteUncabledPorts(CableTerminationType.POWER_PORT, ['pp-1'], deletePorts)).rejects.toThrow(
      new ConflictException(PORT_DELETE_RACE_MESSAGE),
    );
    expect(client.$transaction).toHaveBeenCalledTimes(4);
  });
});
