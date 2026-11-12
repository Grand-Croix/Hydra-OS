import { Injectable } from '@nestjs/common';
import type { Connection } from '@repo/api-client';
import { CableTerminationType } from '@repo/database';
import { resolveFarEnds, toConnection } from '@repo/device-domain';
import { ContextService } from 'src/common/context/context.service';
import { deviceRoleSummary } from 'src/common/summary-select';
import { PrismaClient } from 'src/prisma/prisma.client';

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

  async forPorts(type: CableTerminationType, ids: string[]): Promise<(id: string) => Connection> {
    const farEndOf = await resolveFarEnds(
      this.prisma,
      ids.map((terminationId) => ({ terminationType: type, terminationId })),
      { supplierId: this.contextService.organizationId },
    );
    return (id) => toConnection(farEndOf({ terminationType: type, terminationId: id }), deviceRoleSummary);
  }
}
