import type { ContextService } from 'src/common/context/context.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import type { IpamQueryExecutor } from '../../shared/base-ipam.repository';
import { PrefixRepository } from '../prefix.repository';

const PREFIX_ID = 'prefix-1';

function makeRepo(): PrefixRepository {
  const prisma = {} as unknown as PrismaClient;
  const contextService = {
    organizationId: 'org-1',
    identity: { organizationId: 'org-1' },
    resolveActor: () => ({ actorId: 'user-1', actorType: null }),
  } as unknown as ContextService;
  return new PrefixRepository(prisma, contextService);
}

function makeExecutor(current: Array<{ bridgeId: string; iface: string }>) {
  const createChangelog = vi.fn();
  const executor: IpamQueryExecutor = {
    queryRaw: vi.fn().mockResolvedValue(current),
    executeRaw: vi.fn().mockResolvedValue(1),
    createChangelog,
  };
  return { executor, createChangelog };
}

describe('PrefixRepository.replacePrefixVrrpBindings changelog', () => {
  it('records the binding set before and after a change through the same executor', async () => {
    const { executor, createChangelog } = makeExecutor([
      { bridgeId: 'bridge-b', iface: 'eth1' },
      { bridgeId: 'bridge-a', iface: 'eth0' },
    ]);

    await makeRepo().replacePrefixVrrpBindings(PREFIX_ID, [{ bridgeId: 'bridge-a', iface: 'eth0.100' }], executor);

    expect(createChangelog).toHaveBeenCalledTimes(1);
    expect(createChangelog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tableName: 'PrefixVrrpBinding',
        pk: PREFIX_ID,
        before: {
          bindings: [
            { bridgeId: 'bridge-a', iface: 'eth0' },
            { bridgeId: 'bridge-b', iface: 'eth1' },
          ],
        },
        after: { bindings: [{ bridgeId: 'bridge-a', iface: 'eth0.100' }] },
      }),
    });
  });

  it('records a clear as an empty binding set', async () => {
    const { executor, createChangelog } = makeExecutor([{ bridgeId: 'bridge-a', iface: 'eth0' }]);

    await makeRepo().replacePrefixVrrpBindings(PREFIX_ID, [], executor);

    expect(createChangelog).toHaveBeenCalledWith({
      data: expect.objectContaining({ after: { bindings: [] } }),
    });
  });

  it('writes no changelog row when the binding set does not change', async () => {
    const { executor, createChangelog } = makeExecutor([{ bridgeId: 'bridge-a', iface: 'eth0' }]);

    await makeRepo().replacePrefixVrrpBindings(PREFIX_ID, [{ bridgeId: 'bridge-a', iface: 'eth0' }], executor);

    expect(createChangelog).not.toHaveBeenCalled();
  });

  it('writes no changelog row when the stored and supplied bindings match in a different order', async () => {
    const { executor, createChangelog } = makeExecutor([
      { bridgeId: 'bridge-c', iface: 'eth2' },
      { bridgeId: 'bridge-a', iface: 'eth0' },
      { bridgeId: 'bridge-b', iface: 'eth1' },
    ]);

    await makeRepo().replacePrefixVrrpBindings(
      PREFIX_ID,
      [
        { bridgeId: 'bridge-b', iface: 'eth1' },
        { bridgeId: 'bridge-c', iface: 'eth2' },
        { bridgeId: 'bridge-a', iface: 'eth0' },
      ],
      executor,
    );

    expect(createChangelog).not.toHaveBeenCalled();
  });
});
