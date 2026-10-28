import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type {
  ConnectionCable,
  ConnectionListQuery,
  ConsoleConnectionListResponse,
  DcimCableEnd,
  InterfaceConnectionListResponse,
  PowerConnectionListResponse,
} from '@repo/api-client';
import type { PaginatedResult } from '@repo/database/pagination';
import { type ConnectionKind, orientConnection, resolveCableEnds } from '@repo/device-domain';
import { ContextService } from 'src/common/context/context.service';
import { presentEnd } from '../cable/cable.presenter';
import { CableRecord } from '../cable/cable.record';
import { PowerPortRecord } from '../power-port/power-port.record';

interface ConnectionRow {
  id: string;
  cable: ConnectionCable;
  near: DcimCableEnd | null;
  far: DcimCableEnd | null;
}

@Injectable()
export class ConnectionService {
  constructor(private readonly contextService: ContextService) {}

  async listInterfaceConnections(query: ConnectionListQuery): Promise<InterfaceConnectionListResponse> {
    const page = await this.listPage('interface', query);
    return { ...page, data: page.data.map(({ near, far, ...row }) => ({ ...row, interfaceA: near, interfaceB: far })) };
  }

  async listConsoleConnections(query: ConnectionListQuery): Promise<ConsoleConnectionListResponse> {
    const page = await this.listPage('console', query);
    return {
      ...page,
      data: page.data.map(({ near, far, ...row }) => ({ ...row, consolePort: near, consoleServerPort: far })),
    };
  }

  async listPowerConnections(query: ConnectionListQuery): Promise<PowerConnectionListResponse> {
    const page = await this.listPage('power', query);
    const feedSides = await PowerPortRecord.feedSides(page.data.flatMap(({ near }) => (near ? [near.port.id] : [])));
    return {
      ...page,
      data: page.data.map(({ near, far, ...row }) => ({
        ...row,
        powerPort: near,
        powerOutlet: far,
        feedSide: near ? (feedSides.get(near.port.id) ?? null) : null,
      })),
    };
  }

  private async listPage(kind: ConnectionKind, query: ConnectionListQuery): Promise<PaginatedResult<ConnectionRow>> {
    const page = await CableRecord.listConnections(kind, query, this.contextService.organizationId);
    const ends = await resolveCableEnds(
      ActiveRecordRegistry.client,
      page.data.map((record) => record.data.id),
    );
    return {
      ...page,
      data: page.data.map(({ data: { id, label, status } }) => {
        const { a, b } = ends(id);
        const { near, far } = orientConnection(kind, a, b, (end) => end.port.type);
        return { id, cable: { id, label, status }, near: presentEnd(near), far: presentEnd(far) };
      }),
    };
  }
}
