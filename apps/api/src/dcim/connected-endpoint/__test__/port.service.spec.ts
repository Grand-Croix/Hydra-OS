import { Test } from '@nestjs/testing';
import type { Connection } from '@repo/api-client';
import {
  CableTerminationType,
  ConsolePortType,
  FeedLegPhase,
  PortType,
  PowerOutletType,
  PowerPortType,
  TagObjectType,
} from '@repo/database';
import { TagAssignmentRepository } from '@repo/tags';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortCascadeService } from '../../cable/port-cascade.service';
import { ConsolePortRecord } from '../../console-port/console-port.record';
import { ConsolePortService } from '../../console-port/console-port.service';
import { ConsoleServerPortRecord } from '../../console-server-port/console-server-port.record';
import { ConsoleServerPortService } from '../../console-server-port/console-server-port.service';
import { FrontPortRecord } from '../../front-port/front-port.record';
import { FrontPortService } from '../../front-port/front-port.service';
import { PowerOutletRecord } from '../../power-outlet/power-outlet.record';
import { PowerOutletService } from '../../power-outlet/power-outlet.service';
import { PowerPortRecord } from '../../power-port/power-port.record';
import { PowerPortService } from '../../power-port/power-port.service';
import { RearPortRecord } from '../../rear-port/rear-port.record';
import { RearPortService } from '../../rear-port/rear-port.service';
import { ConnectedEndpointService } from '../connected-endpoint.service';

const PORT_ID = 'port-1';
const base = { id: PORT_ID, deviceId: 'device-1', description: null, createdAt: new Date(), updatedAt: new Date() };
const meta = { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 };
const device = { id: 'device-1', name: 'console-01', role: 'Switch' as const };
const tag = { id: 'tag-1', name: 'oob', slug: 'oob', color: null };

function stub<R>(
  Record: {
    listPaginated(...args: never[]): Promise<{ data: R[]; meta: typeof meta }>;
    findByIdOrThrow(...args: never[]): Promise<R>;
  },
  record: R,
) {
  vi.spyOn(Record, 'listPaginated').mockResolvedValue({ data: [record], meta });
  vi.spyOn(Record, 'findByIdOrThrow').mockResolvedValue(record);
}

const connection: Connection = {
  cable: { id: 'cable-1', label: 'C-01', status: 'CONNECTED' },
  connectedEndpoint: null,
  pathStatus: 'farEndMissing',
  occupied: true,
};

const cases = [
  {
    name: 'ConsolePortService',
    Service: ConsolePortService,
    type: CableTerminationType.CONSOLE_PORT,
    tagObjectType: TagObjectType.CONSOLE_PORT,
    arrange: () =>
      stub(
        ConsolePortRecord,
        ConsolePortRecord.fromRow({ ...base, device, name: 'CP-01', type: ConsolePortType.RJ45, speed: 9600 }),
      ),
  },
  {
    name: 'ConsoleServerPortService',
    Service: ConsoleServerPortService,
    type: CableTerminationType.CONSOLE_SERVER_PORT,
    tagObjectType: TagObjectType.CONSOLE_SERVER_PORT,
    arrange: () =>
      stub(
        ConsoleServerPortRecord,
        ConsoleServerPortRecord.fromRow({ ...base, device, name: 'CSP-01', type: ConsolePortType.RJ45, speed: 9600 }),
      ),
  },
  {
    name: 'PowerPortService',
    Service: PowerPortService,
    type: CableTerminationType.POWER_PORT,
    tagObjectType: TagObjectType.POWER_PORT,
    arrange: () =>
      stub(
        PowerPortRecord,
        PowerPortRecord.fromRow({
          ...base,
          device,
          name: 'PSU1',
          type: PowerPortType.IEC_C14,
          maximumDraw: 800,
          allocatedDraw: 500,
        }),
      ),
  },
  {
    name: 'PowerOutletService',
    Service: PowerOutletService,
    type: CableTerminationType.POWER_OUTLET,
    tagObjectType: TagObjectType.POWER_OUTLET,
    arrange: () =>
      stub(
        PowerOutletRecord,
        PowerOutletRecord.fromRow({
          ...base,
          device,
          powerPortId: null,
          name: 'Outlet-01',
          type: PowerOutletType.IEC_C13,
          feedLegPhase: FeedLegPhase.A,
        }),
      ),
  },
  {
    name: 'FrontPortService',
    Service: FrontPortService,
    type: CableTerminationType.FRONT_PORT,
    tagObjectType: TagObjectType.FRONT_PORT,
    arrange: () =>
      stub(
        FrontPortRecord,
        FrontPortRecord.fromRow({
          ...base,
          device,
          name: 'FP-01',
          type: PortType.LC,
          rearPortId: 'rp-1',
          rearPort: { id: 'rp-1', name: 'RP-01', positions: 12 },
          rearPortPosition: 1,
        }),
      ),
  },
  {
    name: 'RearPortService',
    Service: RearPortService,
    type: CableTerminationType.REAR_PORT,
    tagObjectType: TagObjectType.REAR_PORT,
    arrange: () =>
      stub(
        RearPortRecord,
        RearPortRecord.fromRow({
          ...base,
          device,
          name: 'RP-01',
          type: PortType.MPO,
          positions: 12,
          frontPorts: [{ id: 'fp-1', name: 'FP-01', rearPortPosition: 1 }],
        }),
      ),
  },
];

async function build(Service: (typeof cases)[number]['Service']) {
  vi.spyOn(PowerPortRecord, 'feedSides').mockResolvedValue(new Map());
  const tagsByObject = vi.fn().mockResolvedValue(new Map([[PORT_ID, [tag]]]));
  const module = await Test.createTestingModule({
    providers: [
      Service,
      ConnectedEndpointService,
      { provide: PortCascadeService, useValue: {} },
      { provide: PrismaClient, useValue: {} },
      { provide: ContextService, useValue: {} },
      { provide: TagAssignmentRepository, useValue: { tagsByObject } },
    ],
  }).compile();
  const connectedEndpoints = module.get(ConnectedEndpointService);
  const forPorts = vi.spyOn(connectedEndpoints, 'forPorts').mockResolvedValue(() => connection);
  const forPort = vi.spyOn(connectedEndpoints, 'forPort').mockResolvedValue(connection);
  return { service: module.get(Service), forPorts, forPort, tagsByObject };
}

describe.each(cases)('$name', ({ Service, type, arrange }) => {
  afterEach(() => vi.restoreAllMocks());

  it('resolves the connections of a page for its own termination type', async () => {
    arrange();
    const { service, forPorts } = await build(Service);

    const result = await service.list({ page: 1 });

    expect(forPorts).toHaveBeenCalledWith(type, [PORT_ID]);
    expect(result.meta).toEqual(meta);
    expect(result.data[0]).toMatchObject({ id: PORT_ID, ...connection });
  });

  it('resolves the connection of one port for its own termination type', async () => {
    arrange();
    const { service, forPort } = await build(Service);

    const result = await service.findById(PORT_ID);

    expect(forPort).toHaveBeenCalledWith(type, PORT_ID);
    expect(result).toMatchObject({ id: PORT_ID, ...connection });
  });
});

describe.each(cases.filter((c) => 'tagObjectType' in c))(
  '$name tags and device',
  ({ Service, tagObjectType, arrange }) => {
    afterEach(() => vi.restoreAllMocks());

    it('nests the parent device and the tags of its own object type on list and detail reads', async () => {
      arrange();
      const { service, tagsByObject } = await build(Service);

      const list = await service.list({});
      const detail = await service.findById(PORT_ID);

      expect(tagsByObject).toHaveBeenCalledWith(tagObjectType, [PORT_ID]);
      expect(list.data[0]).toMatchObject({ device, tags: [tag] });
      expect(detail).toMatchObject({ device, tags: [tag] });
    });
  },
);
