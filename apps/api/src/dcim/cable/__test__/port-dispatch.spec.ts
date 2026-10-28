import { CableTerminationType } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { findSupplierPorts, groupIdsByType, type PortClient } from '../port-dispatch';

const select = { id: true, name: true, device: { select: { id: true, name: true, role: true } } };

function client() {
  const delegate = () => ({ findMany: vi.fn().mockResolvedValue([]) });
  return {
    interface: delegate(),
    consolePort: delegate(),
    consoleServerPort: delegate(),
    powerPort: delegate(),
    powerOutlet: delegate(),
    frontPort: delegate(),
    rearPort: delegate(),
    circuitTermination: delegate(),
  };
}

describe('findSupplierPorts', () => {
  it.each([
    [CableTerminationType.CONSOLE_PORT, 'consolePort'],
    [CableTerminationType.CONSOLE_SERVER_PORT, 'consoleServerPort'],
    [CableTerminationType.POWER_PORT, 'powerPort'],
    [CableTerminationType.POWER_OUTLET, 'powerOutlet'],
    [CableTerminationType.FRONT_PORT, 'frontPort'],
    [CableTerminationType.REAR_PORT, 'rearPort'],
  ] as const)('queries %s through the %s delegate scoped to the supplier', async (type, delegate) => {
    const prisma = client();

    await findSupplierPorts(prisma as unknown as PortClient, type, { ids: ['p-1'], supplierId: 's-1' });

    expect(prisma[delegate].findMany).toHaveBeenCalledWith({
      where: { id: { in: ['p-1'] }, device: { supplierId: 's-1' } },
      select,
    });
  });

  it('skips soft-deleted interfaces only when asked', async () => {
    const prisma = client();

    await findSupplierPorts(prisma as unknown as PortClient, CableTerminationType.INTERFACE, {
      ids: ['if-1'],
      supplierId: 's-1',
      liveInterfacesOnly: true,
    });
    await findSupplierPorts(prisma as unknown as PortClient, CableTerminationType.INTERFACE, {
      ids: ['if-1'],
      supplierId: 's-1',
    });

    expect(prisma.interface.findMany.mock.calls.map(([args]) => args.where.deletedAt)).toEqual([null, undefined]);
  });

  it('resolves circuit sides on the supplier circuits, with the circuit in place of a device', async () => {
    const prisma = client();
    prisma.circuitTermination.findMany.mockResolvedValue([
      { id: 'ct-1', termSide: 'A', circuit: { id: 'circuit-1', cid: 'CID-100' } },
    ]);

    const rows = await findSupplierPorts(prisma as unknown as PortClient, CableTerminationType.CIRCUIT_TERMINATION, {
      ids: ['ct-1'],
      supplierId: 's-1',
    });

    expect(prisma.circuitTermination.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['ct-1'] }, circuit: { organizationId: 's-1' } },
      select: { id: true, termSide: true, circuit: { select: { id: true, cid: true } } },
    });
    expect(rows).toEqual([
      { id: 'ct-1', name: 'Side A', device: null, circuit: { id: 'circuit-1', cid: 'CID-100', termSide: 'A' } },
    ]);
  });
});

describe('groupIdsByType', () => {
  it('buckets ids per termination type in first-seen order', () => {
    const grouped = groupIdsByType([
      { terminationType: CableTerminationType.INTERFACE, terminationId: 'if-1' },
      { terminationType: CableTerminationType.REAR_PORT, terminationId: 'rp-1' },
      { terminationType: CableTerminationType.INTERFACE, terminationId: 'if-2' },
    ]);

    expect([...grouped]).toEqual([
      [CableTerminationType.INTERFACE, ['if-1', 'if-2']],
      [CableTerminationType.REAR_PORT, ['rp-1']],
    ]);
  });
});
