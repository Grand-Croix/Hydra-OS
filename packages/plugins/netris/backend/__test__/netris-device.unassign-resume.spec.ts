import { allocateIpInPrefix } from '@repo/ipam';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DefaultHostConfigMissingException } from '../default-host-config-missing.exception';
import { NetrisDeviceService } from '../netris-device.service';

vi.mock('@repo/ipam', () => ({
  allocateIpInPrefix: vi.fn(),
}));

const TEARDOWN_STEPS = ['delete_nat_rule', 'delete_public_ip', 'delete_private_ip'];

// Checkpoint state is the raw SQL mock: completed_steps reads return the seeded steps, marks are the
// array_append calls, and completion is the `status = 'completed'` UPDATE.
describe('NetrisDeviceService unassign default-host config gaps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(allocateIpInPrefix).mockResolvedValue({ id: 'ip-1', address: '10.0.0.1' } as never);
  });

  interface Opts {
    completedSteps?: string[];
    iface?: { id: string; name: string } | null;
    prefix?: { id: string } | null;
    allocateError?: Error;
  }

  function makeService(opts: Opts = {}) {
    const completed = opts.completedSteps ?? [];
    // ensureDefaultIp's reuse check runs inside this transaction before any allocation: "reassigned" and
    // "count" always report no existing/held address so every scenario falls through to the real checks below.
    const tx = {
      $executeRawUnsafe: vi.fn().mockResolvedValue(1),
      $queryRawUnsafe: vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('AS "reassigned"')) return [{ reassigned: false }];
        if (sql.includes('AS "count"')) return [{ count: 0 }];
        return [];
      }),
    };
    const db = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      $executeRawUnsafe: vi.fn().mockResolvedValue(1),
      $queryRawUnsafe: vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('completed_steps')) return [{ completedSteps: completed }];
        if (sql.includes('netris_nat_rule_id')) return [{ netrisNatRuleId: 9 }];
        if (sql.includes('netris_server_id')) return [{ netrisServerId: 42 }];
        return [];
      }),
      deployment: {
        findUnique: vi.fn().mockResolvedValue({ publicIpAddressId: 'ip-public-1', privateIpAddressId: 'ip-private-1' }),
        update: vi.fn().mockResolvedValue(undefined),
      },
      ipAddress: { update: vi.fn().mockResolvedValue(undefined) },
      tag: { findFirst: vi.fn().mockResolvedValue({ id: 'tag-1' }) },
      tagAssignment: { findMany: vi.fn().mockResolvedValue([{ objectId: 'iface-1' }]) },
      interface: {
        findFirst: vi.fn().mockResolvedValue(opts.iface === undefined ? { id: 'iface-1', name: 'eth9' } : opts.iface),
        findMany: vi.fn().mockResolvedValue([{ id: 'iface-1' }]),
      },
      prefix: {
        findFirst: vi.fn().mockResolvedValue(opts.prefix === undefined ? { id: 'prefix-1' } : opts.prefix),
      },
      clusterDeployment: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      zone: { findUnique: vi.fn().mockResolvedValue({ infinibandPartitionManager: 'BROKKR' }) },
    };
    const netris = { deleteNatRule: vi.fn().mockResolvedValue(undefined) };
    const vpcService = { resolveNetrisSite: vi.fn().mockResolvedValue({ id: 1, name: 'site-1' }) };
    const service = Reflect.construct(NetrisDeviceService, [db, {}, netris, vpcService]);
    Reflect.set(service, 'resetDeviceVnet', vi.fn().mockResolvedValue(undefined));
    Reflect.set(service, 'removeServerFromNetrisCluster', vi.fn().mockResolvedValue(undefined));
    // Chronological record across both executors: db and tx calls are interleaved at runtime, so sort by call order.
    let rawCallSeq = 0;
    const rawCallOrder = new Map<unknown, number>();
    const note = (fn: { mock: { calls: unknown[][] } }) => {
      for (const call of fn.mock.calls) if (!rawCallOrder.has(call)) rawCallOrder.set(call, rawCallSeq++);
    };
    const pushedSteps = () => {
      note(db.$executeRawUnsafe);
      note(tx.$executeRawUnsafe);
      return [...db.$executeRawUnsafe.mock.calls, ...tx.$executeRawUnsafe.mock.calls]
        .filter(([sql]: [string]) => sql.includes('array_append'))
        .sort((a, b) => rawCallOrder.get(a)! - rawCallOrder.get(b)!)
        .map(([, , step]: [string, unknown, string]) => step);
    };
    const markedCompleted = () =>
      db.$executeRawUnsafe.mock.calls.some(([sql]: [string]) => sql.includes("status = 'completed'"));
    const unassign = () => service.unassign('dep-1', 'device-1', 'org-1', 'zone-1');
    return { db, netris, unassign, pushedSteps, markedCompleted };
  }

  describe('each gap tears the customer down first, then fails with a retryable 409', () => {
    it.each([
      [
        'the zone has no prefix tagged default-host-primary',
        { prefix: null },
        'Zone zone-1 has no prefix tagged default-host-primary; add one and retry End Rental.',
      ],
      [
        'the device has no north-south interface',
        { iface: null },
        'Device device-1 has no north-south interface; tag one north-south and retry End Rental.',
      ],
      [
        'the zone default-host-primary prefix is full',
        { allocateError: new Error('Prefix prefix-1 (10.0.0.0/24) has no available addresses') },
        'Every prefix tagged default-host-primary in zone zone-1 is full; free an address or add a prefix and retry End Rental.',
      ],
    ])('fails with a 409 when %s', async (_name, gap, message) => {
      const { db, netris, unassign, pushedSteps, markedCompleted } = makeService(gap);
      if (gap.allocateError) vi.mocked(allocateIpInPrefix).mockRejectedValueOnce(gap.allocateError);

      const error = await unassign().catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(DefaultHostConfigMissingException);
      expect(error).toMatchObject({ status: 409, message });
      // Customer teardown ran and was checkpointed before the check failed.
      expect(netris.deleteNatRule).toHaveBeenCalledWith(9);
      expect(db.ipAddress.update).toHaveBeenCalledWith({
        where: { id: 'ip-public-1' },
        data: expect.objectContaining({ deletedAt: expect.any(Date) }),
      });
      expect(db.ipAddress.update).toHaveBeenCalledWith({
        where: { id: 'ip-private-1' },
        data: expect.objectContaining({ deletedAt: expect.any(Date) }),
      });
      expect(pushedSteps()).toEqual(TEARDOWN_STEPS);
      expect(markedCompleted()).toBe(false);
    });
  });

  it('keeps other ipam allocator errors as plain 500s', async () => {
    const { unassign } = makeService();
    vi.mocked(allocateIpInPrefix).mockRejectedValueOnce(new Error('ipam constraint violated'));

    await expect(unassign()).rejects.toThrow('ipam constraint violated');
  });

  it('resumes past the checkpointed teardown and completes once the config is fixed', async () => {
    const { db, netris, unassign, pushedSteps, markedCompleted } = makeService({ completedSteps: TEARDOWN_STEPS });

    await unassign();

    expect(netris.deleteNatRule).not.toHaveBeenCalled();
    expect(db.ipAddress.update).not.toHaveBeenCalled();
    expect(allocateIpInPrefix).toHaveBeenCalledTimes(1);
    // The teardown steps were seeded on the checkpoint, so only the remaining steps get pushed now; the
    // create_default_ip mark rides the allocation transaction, so it lands after the later steps' marks.
    expect(pushedSteps()).toEqual([
      'unassign_from_vnet',
      'remove_from_cluster',
      'unassign_db_cluster',
      'create_default_ip',
    ]);
    expect(markedCompleted()).toBe(true);
  });

  it('still rejects with a 409 on resume when the gap persists', async () => {
    const { unassign } = makeService({ completedSteps: TEARDOWN_STEPS, prefix: null });

    const error = await unassign().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DefaultHostConfigMissingException);
    expect(error).toMatchObject({
      status: 409,
      message: 'Zone zone-1 has no prefix tagged default-host-primary; add one and retry End Rental.',
    });
  });
});
