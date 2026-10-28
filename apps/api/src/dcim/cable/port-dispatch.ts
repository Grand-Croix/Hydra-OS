import { CableTerminationType, type CircuitTerminationSide, type DeviceRole, type PrismaClient } from '@repo/database';
import { deviceRoleSummarySelect } from 'src/common/summary-select';

export type PortClient = Pick<
  PrismaClient,
  | 'interface'
  | 'consolePort'
  | 'consoleServerPort'
  | 'powerPort'
  | 'powerOutlet'
  | 'frontPort'
  | 'rearPort'
  | 'circuitTermination'
>;

/** A device port, or a circuit side (no device) for `CIRCUIT_TERMINATION`. */
export interface PortRow {
  id: string;
  name: string;
  device: { id: string; name: string; role: DeviceRole | null } | null;
  circuit: { id: string; cid: string; termSide: CircuitTerminationSide } | null;
}

export interface PortRef {
  terminationType: CableTerminationType;
  terminationId: string;
}

const portSelect = { id: true, name: true, device: { select: deviceRoleSummarySelect } } as const;

const onDevice = (rows: Array<{ id: string; name: string; device: PortRow['device'] }>): PortRow[] =>
  rows.map((row) => ({ ...row, circuit: null }));

/** Ports of one termination type among `ids` on the supplier's devices; circuit sides on its circuits. */
export async function findSupplierPorts(
  client: PortClient,
  type: CableTerminationType,
  filter: { ids: string[]; supplierId: string; liveInterfacesOnly?: boolean },
): Promise<PortRow[]> {
  const where = { id: { in: filter.ids }, device: { supplierId: filter.supplierId } };
  switch (type) {
    case CableTerminationType.INTERFACE:
      return onDevice(
        await client.interface.findMany({
          where: filter.liveInterfacesOnly ? { ...where, deletedAt: null } : where,
          select: portSelect,
        }),
      );
    case CableTerminationType.CONSOLE_PORT:
      return onDevice(await client.consolePort.findMany({ where, select: portSelect }));
    case CableTerminationType.CONSOLE_SERVER_PORT:
      return onDevice(await client.consoleServerPort.findMany({ where, select: portSelect }));
    case CableTerminationType.POWER_PORT:
      return onDevice(await client.powerPort.findMany({ where, select: portSelect }));
    case CableTerminationType.POWER_OUTLET:
      return onDevice(await client.powerOutlet.findMany({ where, select: portSelect }));
    case CableTerminationType.FRONT_PORT:
      return onDevice(await client.frontPort.findMany({ where, select: portSelect }));
    case CableTerminationType.REAR_PORT:
      return onDevice(await client.rearPort.findMany({ where, select: portSelect }));
    case CableTerminationType.CIRCUIT_TERMINATION: {
      const sides = await client.circuitTermination.findMany({
        where: { id: { in: filter.ids }, circuit: { organizationId: filter.supplierId } },
        select: { id: true, termSide: true, circuit: { select: { id: true, cid: true } } },
      });
      return sides.map(({ id, termSide, circuit }) => ({
        id,
        name: `Side ${termSide}`,
        device: null,
        circuit: { ...circuit, termSide },
      }));
    }
    default: {
      const unhandled: never = type;
      throw new Error(`Unhandled CableTerminationType: ${String(unhandled)}`);
    }
  }
}

export function groupIdsByType(refs: PortRef[]): Map<CableTerminationType, string[]> {
  const idsByType = new Map<CableTerminationType, string[]>();
  for (const { terminationType, terminationId } of refs) {
    const ids = idsByType.get(terminationType);
    if (ids) ids.push(terminationId);
    else idsByType.set(terminationType, [terminationId]);
  }
  return idsByType;
}
