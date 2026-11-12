import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, Prisma, TagObjectType } from '@repo/database';
import { releasePrimaryIpSlots } from '@repo/device-domain';
import type { CascadeDeleteAudit, RemovedRecord } from 'src/common/cascade-delete/cascade-delete-audit.service';
import type { ContextService } from 'src/common/context/context.service';
import type { LoggerService } from 'src/logger/logger.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InterfaceRecord } from '../../interface/interface.record';
import { RearPortRecord } from '../../rear-port/rear-port.record';
import { PortCascadeService } from '../port-cascade.service';

vi.mock('@repo/device-domain', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@repo/device-domain')>()),
  releasePrimaryIpSlots: vi.fn(),
}));

const ORG = 'org-1';
const IFACE_ID = '11111111-1111-4111-8111-111111111111';
const REAR_ID = '22222222-2222-4222-8222-222222222222';
const FRONT_ID = '33333333-3333-4333-8333-333333333333';
const FAR_ID = '44444444-4444-4444-8444-444444444444';

interface Lab {
  attached: Array<{ cableId: string }>;
  ends: Array<{ cableId: string; terminationType: CableTerminationType; terminationId: string }>;
  farEndOwner: string;
  ipOwner?: string;
}

function makeClient(lab: Lab) {
  let retired = false;
  const ipRow = () => ({ id: 'ip-1', address: '10.0.0.5/24', deletedAt: retired ? new Date('2026-10-29') : null });
  vi.mocked(releasePrimaryIpSlots).mockResolvedValue(['dev-9']);
  const client = {
    cableTermination: {
      findMany: vi.fn(async (args: { where: object }) => ('OR' in args.where ? lab.attached : lab.ends)),
      deleteMany: vi.fn(),
    },
    frontPort: {
      findMany: vi.fn(async (args: { select?: object }) =>
        args.select
          ? [{ id: FRONT_ID, device: { supplierId: ORG } }]
          : [{ id: FRONT_ID, name: 'FP-1', rearPortId: REAR_ID }],
      ),
      deleteMany: vi.fn(),
    },
    ipAddress: {
      findMany: vi.fn(async (args: { select?: object }) =>
        args.select ? [{ id: 'ip-1', organizationId: lab.ipOwner ?? ORG }] : [ipRow()],
      ),
      updateMany: vi.fn(async () => {
        retired = true;
        return { count: 1 };
      }),
    },
    cable: {
      findMany: vi.fn().mockResolvedValue([{ id: 'cable-1', label: 'uplink', terminations: [] }]),
      deleteMany: vi.fn(),
    },
    tagAssignment: { deleteMany: vi.fn() },
    interface: {
      findMany: vi.fn(async (args: { where: { device?: { supplierId: string } } }) =>
        !args.where.device || args.where.device.supplierId === lab.farEndOwner
          ? [{ id: FAR_ID, name: 'eth9', device: null }]
          : [],
      ),
      delete: vi.fn().mockResolvedValue({ id: IFACE_ID, name: 'eth0', deviceId: 'dev-1' }),
    },
    rearPort: { delete: vi.fn().mockResolvedValue({ id: REAR_ID, name: 'RP-1', deviceId: 'panel-1' }) },
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation((run: (tx: typeof client) => Promise<unknown>) => run(client));
  return client;
}

function makeAudit() {
  return {
    requirePermissions: vi.fn((keys: string[]) => keys.map((key) => `intent:${key}`)),
    assertPermitted: vi.fn(),
    recordChangelog: vi.fn(),
    recordEvents: vi.fn(),
    supersede: vi.fn(),
  };
}

function makeService(audit: ReturnType<typeof makeAudit>) {
  const context = {
    organizationId: ORG,
    buildAuditPayload: () => ({ triggeredBy: 'user-1', triggeredByEmail: 'owner@example.com' }),
  };
  return new PortCascadeService(
    audit as unknown as CascadeDeleteAudit,
    context as unknown as ContextService,
    { log: vi.fn() } as unknown as LoggerService,
  );
}

const removedKeys = (audit: ReturnType<typeof makeAudit>) =>
  audit.recordChangelog.mock.calls[0][1].map((record: RemovedRecord) => `${record.table}:${record.id}`);

const cabledTo = (terminationType: CableTerminationType, terminationId: string, farEndOwner = ORG): Lab => ({
  attached: [{ cableId: 'cable-1' }],
  ends: [
    { cableId: 'cable-1', terminationType, terminationId },
    { cableId: 'cable-1', terminationType: CableTerminationType.INTERFACE, terminationId: FAR_ID },
  ],
  farEndOwner,
});

describe('PortCascadeService', () => {
  let client: ReturnType<typeof makeClient>;

  function arrange(lab: Lab) {
    client = makeClient(lab);
    ActiveRecordRegistry.configureForTest(client, () => ({
      organizationId: ORG,
      permissions: new Set(['dcim:read', 'dcim:delete', 'ipam:delete']),
    }));
  }

  beforeEach(() => {
    arrange(cabledTo(CableTerminationType.INTERFACE, IFACE_ID));
    vi.spyOn(InterfaceRecord, 'findByIdOrThrow').mockResolvedValue({ data: { deviceId: 'dev-1' } } as never);
    vi.spyOn(RearPortRecord, 'findByIdOrThrow').mockResolvedValue({ data: { deviceId: 'panel-1' } } as never);
  });

  afterEach(() => vi.restoreAllMocks());

  it('removes an interface with its cable and retires its addresses in one serializable transaction', async () => {
    const audit = makeAudit();

    await expect(makeService(audit).forceDelete(CableTerminationType.INTERFACE, IFACE_ID)).resolves.toEqual({
      deviceId: 'dev-1',
      releasedDeviceIds: ['dev-9'],
    });

    expect(client.$transaction).toHaveBeenCalledTimes(1);
    expect(client.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    expect(client.cable.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['cable-1'] } } });
    expect(client.tagAssignment.deleteMany).toHaveBeenCalledWith({
      where: { objectType: TagObjectType.CABLE, objectId: { in: ['cable-1'] } },
    });
    expect(client.interface.delete).toHaveBeenCalledWith({ where: { id: IFACE_ID, device: { supplierId: ORG } } });
    expect(client.ipAddress.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ip-1'] }, organizationId: ORG, deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });
    expect(removedKeys(audit)).toEqual([`Interface:${IFACE_ID}`, 'Cable:cable-1', 'IpAddress:ip-1']);
    const ip = audit.recordChangelog.mock.calls[0][1][2];
    expect(ip).toMatchObject({ resource: 'ipam', before: { deletedAt: null }, after: { deletedAt: expect.any(String) } });
    expect(client.interface.delete.mock.invocationCallOrder[0]).toBeLessThan(
      client.ipAddress.findMany.mock.invocationCallOrder.at(-1) ?? 0,
    );
    const [, events, root] = audit.recordEvents.mock.calls[0];
    expect(events).toHaveLength(3);
    expect(root).toMatchObject({ table: 'Interface', id: IFACE_ID, label: 'eth0' });
  });

  it("refuses, removing nothing, when the port's cable runs to another supplier's port", async () => {
    arrange(cabledTo(CableTerminationType.INTERFACE, IFACE_ID, 'org-2'));
    const audit = makeAudit();
    const refusal =
      'This port is tied to 1 cable another organization owns, so it cannot be force-deleted. Ask an operator to detach them first.';

    await expect(makeService(audit).impact('interface', IFACE_ID)).resolves.toMatchObject({ refusal });
    await expect(makeService(audit).forceDelete(CableTerminationType.INTERFACE, IFACE_ID)).rejects.toThrow(
      new ConflictException(refusal),
    );

    expect(client.$transaction).not.toHaveBeenCalled();
    expect(client.cable.deleteMany).not.toHaveBeenCalled();
    expect(client.interface.delete).not.toHaveBeenCalled();
  });

  it('refuses when an address on the interface belongs to another organization', async () => {
    arrange({ ...cabledTo(CableTerminationType.INTERFACE, IFACE_ID), ipOwner: 'org-2' });

    await expect(makeService(makeAudit()).forceDelete(CableTerminationType.INTERFACE, IFACE_ID)).rejects.toThrow(
      'This port is tied to 1 IP address another organization owns',
    );
    expect(client.ipAddress.updateMany).not.toHaveBeenCalled();
  });

  it('takes the front ports mapped to a rear port, and their cables, with it', async () => {
    arrange(cabledTo(CableTerminationType.FRONT_PORT, FRONT_ID));
    const audit = makeAudit();

    await makeService(audit).forceDelete(CableTerminationType.REAR_PORT, REAR_ID);

    expect(client.cableTermination.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { terminationType: CableTerminationType.REAR_PORT, terminationId: REAR_ID },
          { terminationType: CableTerminationType.FRONT_PORT, terminationId: FRONT_ID },
        ],
      },
      select: { cableId: true },
    });
    expect(client.frontPort.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [FRONT_ID] }, device: { supplierId: ORG } },
    });
    expect(removedKeys(audit)).toEqual([`RearPort:${REAR_ID}`, 'Cable:cable-1', `FrontPort:${FRONT_ID}`]);
  });

  it('checks each permission once and supersedes those intents once it commits', async () => {
    const audit = makeAudit();

    await makeService(audit).forceDelete(CableTerminationType.INTERFACE, IFACE_ID);

    expect(audit.requirePermissions.mock.calls).toEqual([[['dcim:delete']], [['ipam:delete']]]);
    expect(audit.assertPermitted).toHaveBeenCalledWith(['dcim:delete', 'dcim:delete', 'ipam:delete']);
    expect(audit.supersede).toHaveBeenCalledWith(['intent:dcim:delete', 'intent:ipam:delete']);
  });

  it('removes nothing when the caller lacks a permission the cascade needs', async () => {
    const audit = makeAudit();
    audit.requirePermissions.mockImplementation(() => {
      throw new ForbiddenException();
    });

    await expect(makeService(audit).forceDelete(CableTerminationType.INTERFACE, IFACE_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(client.$transaction).not.toHaveBeenCalled();
    expect(client.interface.delete).not.toHaveBeenCalled();
  });

  it('removes nothing when the transaction finds a record the caller may not delete', async () => {
    const audit = makeAudit();
    audit.assertPermitted.mockImplementation(() => {
      throw new ForbiddenException();
    });

    await expect(makeService(audit).forceDelete(CableTerminationType.INTERFACE, IFACE_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(client.cable.deleteMany).not.toHaveBeenCalled();
    expect(client.interface.delete).not.toHaveBeenCalled();
    expect(audit.supersede).not.toHaveBeenCalled();
  });

  it('leaves its intents pending when the cascade rolls back', async () => {
    const audit = makeAudit();
    audit.recordEvents.mockRejectedValue(new Error('event log unavailable'));

    await expect(makeService(audit).forceDelete(CableTerminationType.INTERFACE, IFACE_ID)).rejects.toThrow(
      'event log unavailable',
    );

    expect(audit.supersede).not.toHaveBeenCalled();
  });

  it('counts what a forced delete would remove and the permission each removal needs', async () => {
    arrange({ ...cabledTo(CableTerminationType.FRONT_PORT, FRONT_ID), attached: [{ cableId: 'cable-1' }] });

    await expect(makeService(makeAudit()).impact('rear-port', REAR_ID)).resolves.toEqual({
      permission: 'dcim:delete',
      removes: [
        { recordType: 'cable', count: 1, permission: 'dcim:delete' },
        { recordType: 'front-port', count: 1, permission: 'dcim:delete' },
      ],
      refusal: null,
    });
    expect(client.$transaction).not.toHaveBeenCalled();
  });

  it('refuses circuit terminations, which are removed with their circuit', async () => {
    await expect(
      makeService(makeAudit()).forceDelete(CableTerminationType.CIRCUIT_TERMINATION, IFACE_ID),
    ).rejects.toThrow('Circuit terminations are deleted with their circuit');
  });
});
