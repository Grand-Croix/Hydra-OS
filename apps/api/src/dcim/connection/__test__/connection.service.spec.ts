import { ActiveRecordRegistry } from '@repo/active-record';
import { CableStatus } from '@repo/database';
import type { CableEnd } from '@repo/device-domain';
import { resolveCableEnds } from '@repo/device-domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CableRecord } from '../../cable/cable.record';
import { PowerPortRecord } from '../../power-port/power-port.record';
import { ConnectionService } from '../connection.service';

vi.mock('@repo/device-domain', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@repo/device-domain')>()),
  resolveCableEnds: vi.fn(),
}));

const meta = { totalItems: 1, page: 1, pageSize: 50, totalPages: 1 };

function cable(id: string, label: string | null) {
  return CableRecord.fromRow({
    id,
    type: null,
    status: CableStatus.CONNECTED,
    label,
    color: null,
    length: null,
    lengthUnit: null,
    description: null,
    cableDetails: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });
}

function end(type: CableEnd['port']['type'], name: string, device: string): CableEnd {
  return {
    port: { id: `${name}-id`, name, type },
    interfaceType: 'ETHERNET_1G',
    device: { id: `${device}-id`, name: device, role: null },
    circuit: null,
    zone: { id: 'zone-id', name: 'Lab' },
    rack: { id: 'rack-id', name: 'R1' },
  };
}

function presented(cableEnd: CableEnd) {
  return {
    port: cableEnd.port,
    device: cableEnd.device,
    circuit: cableEnd.circuit,
    rack: cableEnd.rack,
    zone: cableEnd.zone,
  };
}

describe('ConnectionService', () => {
  const contextService = { organizationId: 'org-1' };
  let service: ConnectionService;
  let listConnections: ReturnType<typeof vi.spyOn>;

  function givenEnds(a: CableEnd | null, b: CableEnd | null) {
    vi.mocked(resolveCableEnds).mockResolvedValue(() => ({ a, b, terminationCount: 2, typeMismatch: false }));
  }

  beforeEach(() => {
    ActiveRecordRegistry.configureForTest({}, () => ({ organizationId: 'org-1', permissions: new Set() }));
    service = new ConnectionService(contextService as never);
    listConnections = vi.spyOn(CableRecord, 'listConnections').mockResolvedValue({ data: [cable('c-1', 'X-1')], meta });
  });

  afterEach(() => vi.restoreAllMocks());

  it('lists interface connections with both cable sides resolved', async () => {
    const a = end('INTERFACE', 'eth0', 'gpu-01');
    const b = end('INTERFACE', 'swp1', 'leaf-01');
    givenEnds(a, b);

    const result = await service.listInterfaceConnections({ page: 1, zoneId: 'zone-id' });

    expect(listConnections).toHaveBeenCalledWith('interface', { page: 1, zoneId: 'zone-id' }, 'org-1');
    expect(result).toEqual({
      meta,
      data: [
        {
          id: 'c-1',
          cable: { id: 'c-1', label: 'X-1', status: CableStatus.CONNECTED },
          interfaceA: presented(a),
          interfaceB: presented(b),
        },
      ],
    });
  });

  it('puts the console port first when it sits on the B side', async () => {
    const server = end('CONSOLE_SERVER_PORT', 'ttyS4', 'cs-01');
    const port = end('CONSOLE_PORT', 'console', 'gpu-01');
    givenEnds(server, port);

    const [row] = (await service.listConsoleConnections({ page: 1 })).data;

    expect(row.consolePort).toEqual(presented(port));
    expect(row.consoleServerPort).toEqual(presented(server));
  });

  it('adds the feed side of the power port', async () => {
    const port = end('POWER_PORT', 'PSU1', 'gpu-01');
    const outlet = end('POWER_OUTLET', 'Outlet 3', 'pdu-a');
    givenEnds(port, outlet);
    const feedSides = vi.spyOn(PowerPortRecord, 'feedSides').mockResolvedValue(new Map([['PSU1-id', 'A']]));

    const [row] = (await service.listPowerConnections({ page: 1 })).data;

    expect(feedSides).toHaveBeenCalledWith(['PSU1-id']);
    expect(row).toMatchObject({ powerPort: presented(port), powerOutlet: presented(outlet), feedSide: 'A' });
  });

  it('reports no feed side when the power port is gone', async () => {
    givenEnds(null, end('POWER_OUTLET', 'Outlet 3', 'pdu-a'));
    vi.spyOn(PowerPortRecord, 'feedSides').mockResolvedValue(new Map());

    const [row] = (await service.listPowerConnections({ page: 1 })).data;

    expect(row).toMatchObject({ powerPort: null, feedSide: null });
  });
});
