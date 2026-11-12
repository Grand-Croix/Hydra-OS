import { Test } from '@nestjs/testing';
import type { Connection } from '@repo/api-client';
import { PowerPortType } from '@repo/database';
import { TagAssignmentRepository } from '@repo/tags';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectedEndpointService } from '../../connected-endpoint/connected-endpoint.service';
import { PowerPortRecord } from '../power-port.record';
import { PowerPortService } from '../power-port.service';
import { PortCascadeService } from '../../cable/port-cascade.service';

const at = new Date();
const server = { id: 'server-1', name: 'gpu-01', role: 'Server' as const };
const pdu = { id: 'pdu-1', name: 'pdu-r01-a', role: 'PDU' as const };
const cable = { id: 'cable-1', label: 'gpu-01 PSU1', status: 'CONNECTED' as const };

const psu = (id: string, description: string | null): PowerPortRecord =>
  PowerPortRecord.fromRow({
    id,
    name: 'PSU1',
    type: PowerPortType.IEC_C14,
    maximumDraw: 57,
    allocatedDraw: 48,
    description,
    deviceId: server.id,
    device: server,
    createdAt: at,
    updatedAt: at,
  });

const toOutlet: Connection = {
  cable,
  connectedEndpoint: {
    cable,
    port: { id: 'outlet-1', name: 'Bank1-1', type: 'POWER_OUTLET' },
    device: pdu,
    circuit: null,
  },
  pathStatus: 'complete',
  occupied: true,
};

describe('PowerPortService feed side', () => {
  let service: PowerPortService;

  beforeEach(async () => {
    vi.spyOn(PowerPortRecord, 'feedSides').mockResolvedValue(
      new Map([
        ['psu-1', 'A'],
        ['psu-2', null],
      ]),
    );
    const module = await Test.createTestingModule({
      providers: [
        PowerPortService,
        {
          provide: ConnectedEndpointService,
          useValue: { forPorts: vi.fn(async () => () => toOutlet), forPort: vi.fn(async () => toOutlet) },
        },
        { provide: TagAssignmentRepository, useValue: { tagsByObject: vi.fn().mockResolvedValue(new Map()) } },
        { provide: PortCascadeService, useValue: {} },
      ],
    }).compile();
    service = module.get(PowerPortService);
  });

  afterEach(() => vi.restoreAllMocks());

  it('takes the derived feed side of one port alongside its far-end outlet', async () => {
    vi.spyOn(PowerPortRecord, 'findByIdOrThrow').mockResolvedValue(psu('psu-1', null));

    await expect(service.findById('psu-1')).resolves.toMatchObject({
      feedSide: 'A',
      connectedEndpoint: { device: pdu },
    });
    expect(PowerPortRecord.feedSides).toHaveBeenCalledWith(['psu-1']);
  });

  it('derives the feed for a whole list page in one lookup', async () => {
    const meta = { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 };
    vi.spyOn(PowerPortRecord, 'listPaginated').mockResolvedValue({
      data: [psu('psu-1', null), psu('psu-2', null)],
      meta,
    });

    const page = await service.list({});

    expect(page.data.map((port) => port.feedSide)).toEqual(['A', null]);
    expect(PowerPortRecord.feedSides).toHaveBeenCalledTimes(1);
  });

  it('reads the feed of a port it just created through the same feed side query', async () => {
    vi.spyOn(PowerPortRecord, 'createForDevice').mockResolvedValue(psu('psu-3', 'PSU1 Feed B (blue)'));
    vi.spyOn(PowerPortRecord, 'feedSides').mockResolvedValue(new Map([['psu-3', 'B']]));

    await expect(service.create(server.id, { name: 'PSU1' })).resolves.toMatchObject({ feedSide: 'B' });
    expect(PowerPortRecord.feedSides).toHaveBeenCalledWith(['psu-3']);
  });
});
