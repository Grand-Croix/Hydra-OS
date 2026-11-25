import {
  PLUGIN_PRISMA_CLIENT,
  type ClusterAttachRequest,
  type ClusterAttachResult,
  type ClusterDetachRequest,
  type ClusterNetworkProvider,
} from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@repo/database';

import { NetrisDeviceService } from './netris-device.service';
import { NetrisVpcService } from './netris-vpc.service';
import { driverAdapterUniqueViolationMessage } from './unique-violation';

const PROVIDER = 'netris';

@Injectable()
export class NetrisClusterProvider implements ClusterNetworkProvider {
  readonly provider = PROVIDER;
  private readonly logger = new Logger(NetrisClusterProvider.name);

  constructor(
    @Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PrismaClient,
    private readonly vpcService: NetrisVpcService,
    private readonly deviceService: NetrisDeviceService,
  ) {}

  async attach(request: ClusterAttachRequest): Promise<ClusterAttachResult> {
    await this.deviceService.assertDeviceMapped(request.deviceId);

    const existingIpAssignment = await this.db.deployment.findUnique({
      where: { id: request.deploymentId },
      select: { privateIpAddressId: true, publicIpAddressId: true },
    });
    const hasLinkedIpAssignment = Boolean(
      existingIpAssignment?.privateIpAddressId || existingIpAssignment?.publicIpAddressId,
    );
    let clusterIdFromMembership: string | null = null;
    if (hasLinkedIpAssignment) {
      // Attach retries with linked IPs must still run assign to repair state left by interrupted unassigns.
      const membership = await this.db.clusterDeployment.findFirst({
        where: { deploymentId: request.deploymentId, cluster: { dateDeleted: null } },
        select: { clusterId: true },
      });
      if (!membership) {
        throw new Error(
          `Deployment ${request.deploymentId} already has assigned IPs but no active cluster membership to resume; run unassign cleanup before retrying`,
        );
      }
      clusterIdFromMembership = membership.clusterId;
      this.logger.log(
        `Resuming attach for deployment ${request.deploymentId}; linked IPs detected and network assignment will be reconciled`,
      );
    }

    const clusterId = clusterIdFromMembership ?? (await this.ensureCluster(request.organizationId, request.zoneId));
    const vpc = await this.vpcService.ensureVpc(clusterId, request.organizationId, request.zoneId);

    try {
      await this.deviceService.assign({
        deploymentId: request.deploymentId,
        deviceId: request.deviceId,
        organizationId: request.organizationId,
        zoneId: request.zoneId,
        clusterId,
        vpc,
      });

      await this.db.clusterDeployment.upsert({
        where: { clusterId_deploymentId: { clusterId, deploymentId: request.deploymentId } },
        create: { clusterId, deploymentId: request.deploymentId },
        update: {},
      });
    } catch (error) {
      this.logger.error(
        `Cluster attach failed for deployment ${request.deploymentId}; rolling back network assignment: ${errorMessage(error)}`,
      );
      try {
        await this.deviceService.unassign(
          request.deploymentId,
          request.deviceId,
          request.organizationId,
          request.zoneId,
          clusterId,
        );
      } catch (rollbackError) {
        this.logger.error(
          `Rollback unassign failed for deployment ${request.deploymentId}: ${errorMessage(rollbackError)}. ` +
            `Preserving original attach failure: ${errorMessage(error)}`,
        );
      }
      throw error;
    }

    return { clusterId };
  }

  async detach(request: ClusterDetachRequest): Promise<void> {
    const membership = await this.db.clusterDeployment.findFirst({
      where: { deploymentId: request.deploymentId, cluster: { dateDeleted: null } },
      select: { cluster: { select: { zoneId: true } } },
    });

    const zoneId = membership?.cluster.zoneId ?? (await this.resolveZoneId(request.deviceId));
    if (!zoneId) throw new Error(`Cluster for deployment ${request.deploymentId} has no zone`);

    await this.deviceService.unassign(request.deploymentId, request.deviceId, request.organizationId, zoneId);
  }

  private async ensureCluster(organizationId: string, zoneId: string): Promise<string> {
    const existing = await this.db.cluster.findFirst({
      where: { organizationId, zoneId, provider: PROVIDER, dateDeleted: null },
      select: { id: true },
      orderBy: { dateCreated: 'asc' },
    });
    if (existing) return existing.id;

    try {
      const created = await this.db.cluster.create({
        data: { name: `netris-${zoneId}`, provider: PROVIDER, organizationId, zoneId },
        select: { id: true },
      });
      return created.id;
    } catch (error) {
      if (!isClusterScopeConflict(error)) throw error;
      const raced = await this.db.cluster.findFirst({
        where: { organizationId, zoneId, provider: PROVIDER, dateDeleted: null },
        select: { id: true },
        orderBy: { dateCreated: 'asc' },
      });
      if (raced) return raced.id;
      throw error;
    }
  }

  private async resolveZoneId(deviceId: string): Promise<string | null> {
    const device = await this.db.device.findUnique({
      where: { id: deviceId },
      select: { zoneId: true },
    });
    return device?.zoneId ?? null;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const PG_UNIQUE_VIOLATION = '23505';
const ACTIVE_ZONE_UNIQUE_INDEX = 'Cluster_active_org_zone_provider_unique';
const ACTIVE_NULL_ZONE_UNIQUE_INDEX = 'Cluster_active_org_provider_without_zone_unique';

function isClusterScopeConflict(error: unknown): boolean {
  const adapterMessage = driverAdapterUniqueViolationMessage(error);
  if (adapterMessage !== null) {
    return adapterMessage.includes(ACTIVE_ZONE_UNIQUE_INDEX) || adapterMessage.includes(ACTIVE_NULL_ZONE_UNIQUE_INDEX);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      const target = error.meta?.target;
      if (Array.isArray(target)) {
        return target.includes('organizationId') && target.includes('provider') && target.includes('zoneId');
      }
      const text = String(target ?? '');
      return text.includes(ACTIVE_ZONE_UNIQUE_INDEX) || text.includes(ACTIVE_NULL_ZONE_UNIQUE_INDEX);
    }
    if (error.code === 'P2010') {
      const code = extractPgCode(error.meta);
      if (code === PG_UNIQUE_VIOLATION) {
        const message = extractMessage(error.meta);
        return message.includes(ACTIVE_ZONE_UNIQUE_INDEX) || message.includes(ACTIVE_NULL_ZONE_UNIQUE_INDEX);
      }
    }
  }
  if (error instanceof Error) {
    const causeCode = extractPgCode(error.cause);
    const causeMessage = extractMessage(error.cause);
    return (
      causeCode === PG_UNIQUE_VIOLATION &&
      (causeMessage.includes(ACTIVE_ZONE_UNIQUE_INDEX) || causeMessage.includes(ACTIVE_NULL_ZONE_UNIQUE_INDEX))
    );
  }
  return false;
}

function extractPgCode(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object') return null;
  const code = Reflect.get(meta, 'code');
  return typeof code === 'string' ? code : null;
}

function extractMessage(meta: unknown): string {
  if (!meta || typeof meta !== 'object') return '';
  const message = Reflect.get(meta, 'message');
  return typeof message === 'string' ? message : '';
}
