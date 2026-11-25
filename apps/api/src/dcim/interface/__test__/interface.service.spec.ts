import { Test } from '@nestjs/testing';
import { CableTerminationType, type Interface, InterfaceType, IpStatus, TagObjectType } from '@repo/database';
import { NOT_CABLED } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import { TagAssignmentRepository } from '@repo/tags';
import { ContextService } from 'src/common/context/context.service';
import { NetplanLiveInvalidatorService } from 'src/zctrl/netplan/netplan-live-invalidator.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortCascadeService } from '../../cable/port-cascade.service';
import { ConnectedEndpointService } from '../../connected-endpoint/connected-endpoint.service';
import { InterfaceRecord } from '../interface.record';
import { InterfaceService } from '../interface.service';

const DEVICE_ID = 'device-1';
const IFACE_ID = 'if-1';

type InterfaceRow = Omit<Interface, 'deletedAt'> & InterfaceRecord['data'];

function interfaceRow(overrides: Partial<InterfaceRow> = {}): InterfaceRow {
  return {
    id: IFACE_ID,
    deviceId: DEVICE_ID,
    name: 'eth0',
    type: InterfaceType.ETHERNET_25G,
    enabled: true,
    mtu: 1500,
    macAddress: null,
    speed: null,
    mgmtOnly: false,
    markConnected: false,
    mode: null,
    description: null,
    linkType: null,
    guid: null,
    portState: null,
    maxSpeedGbps: null,
    pciDeviceId: null,
    deviceComponentId: null,
    lldpNeighborName: null,
    lldpNeighborPort: null,
    lldpNeighborDescr: null,
    lldpNeighborMgmtIp: null,
    lagId: null,
    parentId: null,
    driver: null,
    operstate: null,
    linkOperUp: null,
    linkPhysicalUp: null,
    device: { id: DEVICE_ID, name: 'leaf-01', role: 'Switch' },
    lag: null,
    parent: null,
    ipAddresses: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function persistedInterface(overrides: Partial<InterfaceRow> = {}): InterfaceRecord {
  return InterfaceRecord.fromRow(interfaceRow(overrides));
}

const forDevice = vi.fn();
const tagsByObject = vi.fn();
const forPort = vi.fn();
const forPorts = vi.fn();
const log = vi.fn();
const forceDelete = vi.fn();
const buildAuditPayload = vi.fn(() => ({ triggeredBy: 'u1', triggeredByEmail: 'ops@example.com' }));

async function buildService(): Promise<InterfaceService> {
  vi.clearAllMocks();
  forDevice.mockResolvedValue(undefined);
  tagsByObject.mockResolvedValue(new Map());
  forPort.mockResolvedValue(NOT_CABLED);
  forPorts.mockResolvedValue(() => NOT_CABLED);
  const module = await Test.createTestingModule({
    providers: [
      {
        provide: DeviceTelemetrySync,
        useValue: createDeviceTelemetrySyncMock(),
      },
      InterfaceService,
      { provide: NetplanLiveInvalidatorService, useValue: { forDevice } },
      { provide: TagAssignmentRepository, useValue: { tagsByObject } },
      { provide: ConnectedEndpointService, useValue: { forPort, forPorts } },
      { provide: PortCascadeService, useValue: { forceDelete } },
      { provide: ContextService, useValue: { buildAuditPayload } },
      { provide: `LoggerService${InterfaceService.name}`, useValue: { log } },
    ],
  }).compile();
  return module.get(InterfaceService);
}

describe('InterfaceService list enrichment', () => {
  let service: InterfaceService;
  const meta = { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 };
  const tag = { id: 'tag-1', name: 'Cabling Red', slug: 'cabling-red', color: 'ff0000' };
  const connection = {
    cable: { id: 'c-1', label: 'C-1', status: 'CONNECTED' as const },
    connectedEndpoint: {
      cable: { id: 'c-1', label: 'C-1', status: 'CONNECTED' as const },
      port: { id: 'if-far', name: 'swp9', type: CableTerminationType.INTERFACE },
      device: { id: 'device-2', name: 'spine-01' },
    },
    pathStatus: 'complete' as const,
    occupied: true,
  };

  beforeEach(async () => {
    service = await buildService();
    tagsByObject.mockResolvedValue(new Map([[IFACE_ID, [tag]]]));
    forPorts.mockResolvedValue((id: string) => (id === IFACE_ID ? connection : NOT_CABLED));
  });

  afterEach(() => vi.restoreAllMocks());

  it('list passes every filter to the record and keys tags and connections by interface id', async () => {
    const listPaginated = vi
      .spyOn(InterfaceRecord, 'listPaginated')
      .mockResolvedValue({ data: [persistedInterface(), persistedInterface({ id: 'if-2', name: 'eth1' })], meta });

    const query = { page: 1, pageSize: 50, deviceId: DEVICE_ID, tagId: ['tag-1'] };
    const result = await service.list(query);

    expect(listPaginated).toHaveBeenCalledWith(query);
    expect(tagsByObject).toHaveBeenCalledWith(TagObjectType.INTERFACE, [IFACE_ID, 'if-2']);
    expect(forPorts).toHaveBeenCalledWith(CableTerminationType.INTERFACE, [IFACE_ID, 'if-2']);
    expect(result.meta).toEqual(meta);
    expect(result.data.map((r) => [r.id, r.tags, r.pathStatus, r.connectedEndpoint?.port.name])).toEqual([
      [IFACE_ID, [tag], 'complete', 'swp9'],
      ['if-2', [], 'notCabled', undefined],
    ]);
  });

  it('listForDevice enriches each row with its tags, connection and projected ip addresses', async () => {
    const ip = {
      id: 'ip-1',
      address: '10.0.0.1/24',
      status: IpStatus.ACTIVE,
      dnsName: 'eth0.leaf-01',
      vrf: { id: 'vrf-1', name: 'oob' },
    };
    vi.spyOn(InterfaceRecord, 'listForDevice').mockResolvedValue([
      persistedInterface({ ipAddresses: [ip] }),
      persistedInterface({ id: 'if-2', name: 'eth1', markConnected: true }),
    ]);

    const result = await service.listForDevice(DEVICE_ID);

    expect(tagsByObject).toHaveBeenCalledWith(TagObjectType.INTERFACE, [IFACE_ID, 'if-2']);
    expect(forPorts).toHaveBeenCalledWith(CableTerminationType.INTERFACE, [IFACE_ID, 'if-2']);
    expect(result.map((r) => [r.id, r.tags, r.connectedEndpoint?.device.name, r.occupied, r.ipAddresses])).toEqual([
      [IFACE_ID, [tag], 'spine-01', true, [ip]],
      ['if-2', [], undefined, true, []],
    ]);
  });

  it('findById nests the parent device, LAG, child interfaces and LAG members', async () => {
    const member = { id: 'if-9', name: 'swp9', type: InterfaceType.ETHERNET_100G, enabled: true };
    vi.spyOn(InterfaceRecord, 'findByIdOrThrow').mockResolvedValue(
      persistedInterface({
        type: InterfaceType.BOND,
        lag: { id: 'bond-0', name: 'bond0' },
        children: [member],
        lagMembers: [member],
      }),
    );

    const result = await service.findById(IFACE_ID);

    expect(result).toMatchObject({
      device: { id: DEVICE_ID, name: 'leaf-01', role: 'Switch' },
      lag: { id: 'bond-0', name: 'bond0' },
      parent: null,
      children: [member],
      lagMembers: [member],
      tags: [tag],
    });
  });
});

describe('InterfaceService live netplan invalidation', () => {
  let service: InterfaceService;

  beforeEach(async () => {
    service = await buildService();
  });

  afterEach(() => vi.restoreAllMocks());

  it('invalidates the live netplan when an interface is renamed', async () => {
    vi.spyOn(InterfaceRecord, 'updateById').mockResolvedValue(persistedInterface({ name: 'eth1' }));
    vi.spyOn(InterfaceRecord, 'findByIdOrThrow').mockResolvedValue(persistedInterface({ name: 'eth1' }));

    const result = await service.update(IFACE_ID, { name: 'eth1' });

    expect(result.name).toBe('eth1');
    expect(forDevice).toHaveBeenCalledWith(DEVICE_ID);
  });

  it('invalidates the live netplan when an interface is created', async () => {
    vi.spyOn(InterfaceRecord, 'createForDevice').mockResolvedValue(persistedInterface());
    vi.spyOn(InterfaceRecord, 'findByIdOrThrow').mockResolvedValue(persistedInterface());

    await service.create(DEVICE_ID, { name: 'eth0' });

    expect(forDevice).toHaveBeenCalledWith(DEVICE_ID);
  });

  it('invalidates the live netplan after an interface is deleted', async () => {
    const deleteById = vi
      .spyOn(InterfaceRecord, 'deleteById')
      .mockResolvedValue({ deviceId: DEVICE_ID, releasedDeviceIds: [] });

    await service.delete(IFACE_ID);

    expect(deleteById).toHaveBeenCalledWith(IFACE_ID);
    expect(forDevice).toHaveBeenCalledWith(DEVICE_ID);
    expect(deleteById.mock.invocationCallOrder[0]).toBeLessThan(forDevice.mock.invocationCallOrder[0]);
  });

  it('routes a forced delete through the cascade and still invalidates the live netplan', async () => {
    const deleteById = vi.spyOn(InterfaceRecord, 'deleteById');
    forceDelete.mockResolvedValue({ deviceId: DEVICE_ID, releasedDeviceIds: [] });

    await service.delete(IFACE_ID, true);

    expect(forceDelete).toHaveBeenCalledWith('INTERFACE', IFACE_ID);
    expect(deleteById).not.toHaveBeenCalled();
    expect(forDevice).toHaveBeenCalledWith(DEVICE_ID);
  });

  it('invalidates the live netplan once after a bulk apply', async () => {
    vi.spyOn(InterfaceRecord, 'bulkApplyForDevice').mockResolvedValue({ releasedDeviceIds: [] });

    await service.bulkApply(DEVICE_ID, { deletes: [], updates: [{ id: IFACE_ID, name: 'eth1' }], creates: [] });

    expect(forDevice).toHaveBeenCalledTimes(1);
    expect(forDevice).toHaveBeenCalledWith(DEVICE_ID);
  });

  it('leaves the live netplan alone when the interface update rejects', async () => {
    vi.spyOn(InterfaceRecord, 'updateById').mockRejectedValue(new Error('name taken'));

    await expect(service.update(IFACE_ID, { name: 'eth1' })).rejects.toThrow('name taken');
    expect(forDevice).not.toHaveBeenCalled();
  });

  it('leaves the live netplan alone when the interface create rejects', async () => {
    vi.spyOn(InterfaceRecord, 'createForDevice').mockRejectedValue(new Error('name taken'));

    await expect(service.create(DEVICE_ID, { name: 'eth0' })).rejects.toThrow('name taken');
    expect(forDevice).not.toHaveBeenCalled();
  });

  it('leaves the live netplan alone when the interface delete rejects', async () => {
    vi.spyOn(InterfaceRecord, 'deleteById').mockRejectedValue(new Error('interface not found'));

    await expect(service.delete(IFACE_ID)).rejects.toThrow('interface not found');
    expect(forDevice).not.toHaveBeenCalled();
  });

  it('leaves the live netplan alone when the bulk apply rejects', async () => {
    vi.spyOn(InterfaceRecord, 'bulkApplyForDevice').mockRejectedValue(new Error('name taken'));

    await expect(
      service.bulkApply(DEVICE_ID, { deletes: [], updates: [{ id: IFACE_ID, name: 'eth1' }], creates: [] }),
    ).rejects.toThrow('name taken');
    expect(forDevice).not.toHaveBeenCalled();
  });
});
