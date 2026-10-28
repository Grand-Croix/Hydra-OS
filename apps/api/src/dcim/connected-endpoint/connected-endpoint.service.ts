import { Injectable } from '@nestjs/common';
import type { Connection, ConnectionCable } from '@repo/api-client';
import { CableTerminationType } from '@repo/database';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { findSupplierPorts, groupIdsByType, type PortRef, type PortRow } from '../cable/port-dispatch';

export const NOT_CABLED: Connection = {
  cable: null,
  connectedEndpoint: null,
  pathStatus: 'notCabled',
  occupied: false,
};

function refKey({ terminationType, terminationId }: PortRef): string {
  return `${terminationType}:${terminationId}`;
}

// Resolves the direct far end of each port's cable (NetBox `link_peers`). Raw Prisma because the
// polymorphic termination join spans seven port tables that no single record expresses.
@Injectable()
export class ConnectedEndpointService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
  ) {}

  async forPort(type: CableTerminationType, id: string): Promise<Connection> {
    const connectionOf = await this.forPorts(type, [id]);
    return connectionOf(id);
  }

  /** Returns a lookup over the given ports; a port with no cable resolves to `NOT_CABLED`. */
  async forPorts(type: CableTerminationType, ids: string[]): Promise<(id: string) => Connection> {
    const connections = new Map<string, Connection>();
    const connectionOf = (id: string) => connections.get(id) ?? NOT_CABLED;
    if (ids.length === 0) return connectionOf;

    const terminations = await this.prisma.cableTermination.findMany({
      where: { terminationType: type, terminationId: { in: ids } },
      select: {
        terminationId: true,
        cable: {
          select: {
            id: true,
            label: true,
            status: true,
            terminations: { select: { terminationType: true, terminationId: true } },
          },
        },
      },
    });

    const ends = terminations.map((t) => ({
      id: t.terminationId,
      cable: t.cable,
      far: t.cable.terminations.find(
        (other) => other.terminationType !== type || other.terminationId !== t.terminationId,
      ),
    }));
    const farPorts = await this.loadFarPorts(ends.flatMap((end) => (end.far ? [end.far] : [])));

    for (const { id, cable: cableRow, far } of ends) {
      const cable: ConnectionCable = { id: cableRow.id, label: cableRow.label, status: cableRow.status };
      const farPort = far ? farPorts.get(refKey(far)) : undefined;
      const connectedEndpoint =
        far && farPort
          ? {
              cable,
              port: { id: farPort.id, name: farPort.name, type: far.terminationType },
              device: farPort.device,
              circuit: farPort.circuit,
            }
          : null;
      connections.set(id, {
        cable,
        connectedEndpoint,
        pathStatus: connectedEndpoint ? 'complete' : 'farEndMissing',
        occupied: true,
      });
    }
    return connectionOf;
  }

  private async loadFarPorts(refs: PortRef[]): Promise<Map<string, PortRow>> {
    const supplierId = this.contextService.organizationId;
    const rowsByType = await Promise.all(
      [...groupIdsByType(refs)].map(async ([terminationType, ids]) => {
        const rows = await findSupplierPorts(this.prisma, terminationType, {
          ids,
          supplierId,
          liveInterfacesOnly: true,
        });
        return rows.map((row): [string, PortRow] => [refKey({ terminationType, terminationId: row.id }), row]);
      }),
    );
    return new Map(rowsByType.flat());
  }
}
