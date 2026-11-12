import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { DeleteImpact } from '@repo/api-client';
import { CableTerminationType, type IpAddress, Prisma, TagObjectType } from '@repo/database';
import {
  CONSOLE_PORT_TABLE,
  CONSOLE_SERVER_PORT_TABLE,
  FRONT_PORT_TABLE,
  INTERFACE_TABLE,
  portOwnership,
  portRefKey,
  type PortTable,
  POWER_OUTLET_TABLE,
  POWER_PORT_TABLE,
  REAR_PORT_TABLE,
  releasePrimaryIpSlots,
  runSerializable,
} from '@repo/device-domain';
import { deleteObjectTagAssignments } from '@repo/tags';
import {
  CABLE_PORT_TYPE_BY_SLUG,
  cableLabel,
  type CablePortSlug,
  changelogSnapshot,
  crossOrganizationRefusal,
  type DeleteImpactItem,
  describeDeleteImpact,
  PORT_DELETE_RACE_MESSAGE,
} from '@repo/utils';
import {
  CascadeDeleteAudit,
  DCIM_DELETE,
  IPAM_DELETE,
  type RemovedRecord,
} from 'src/common/cascade-delete/cascade-delete-audit.service';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { ConsolePortRecord } from '../console-port/console-port.record';
import { ConsoleServerPortRecord } from '../console-server-port/console-server-port.record';
import { FrontPortRecord } from '../front-port/front-port.record';
import { InterfaceRecord } from '../interface/interface.record';
import { PowerOutletRecord } from '../power-outlet/power-outlet.record';
import { PowerPortRecord } from '../power-port/power-port.record';
import { RearPortRecord } from '../rear-port/rear-port.record';

type PortEnd = { terminationType: CableTerminationType; terminationId: string };

interface PortKind extends Pick<PortTable, 'table' | 'tagObjectType'> {
  /** Tenant-scoped read: a port outside the caller's organization is a 404. */
  find: (id: string) => Promise<{ data: { deviceId?: string } }>;
  remove: (tx: Prisma.TransactionClient, id: string, supplierId: string) => Promise<{ id: string; name: string }>;
}

const onSupplierDevice = (id: string, supplierId: string) => ({ id, device: { supplierId } });

const PORT_KINDS: Record<Exclude<CableTerminationType, 'CIRCUIT_TERMINATION'>, PortKind> = {
  INTERFACE: {
    ...INTERFACE_TABLE,
    find: (id) => InterfaceRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.interface.delete({ where: onSupplierDevice(id, supplierId) }),
  },
  CONSOLE_PORT: {
    ...CONSOLE_PORT_TABLE,
    find: (id) => ConsolePortRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.consolePort.delete({ where: onSupplierDevice(id, supplierId) }),
  },
  CONSOLE_SERVER_PORT: {
    ...CONSOLE_SERVER_PORT_TABLE,
    find: (id) => ConsoleServerPortRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.consoleServerPort.delete({ where: onSupplierDevice(id, supplierId) }),
  },
  POWER_PORT: {
    ...POWER_PORT_TABLE,
    find: (id) => PowerPortRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.powerPort.delete({ where: onSupplierDevice(id, supplierId) }),
  },
  POWER_OUTLET: {
    ...POWER_OUTLET_TABLE,
    find: (id) => PowerOutletRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.powerOutlet.delete({ where: onSupplierDevice(id, supplierId) }),
  },
  FRONT_PORT: {
    ...FRONT_PORT_TABLE,
    find: (id) => FrontPortRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.frontPort.delete({ where: onSupplierDevice(id, supplierId) }),
  },
  REAR_PORT: {
    ...REAR_PORT_TABLE,
    find: (id) => RearPortRecord.findByIdOrThrow(id),
    remove: (tx, id, supplierId) => tx.rearPort.delete({ where: onSupplierDevice(id, supplierId) }),
  },
};

interface Attachments {
  cableIds: string[];
  frontPortIds: string[];
  ipIds: string[];
  /** What the cascade would reach that another organization owns; any of it refuses the delete. */
  foreign: Array<Pick<DeleteImpactItem, 'recordType' | 'count'>>;
}

export interface ForcedPortDelete {
  deviceId: string;
  releasedDeviceIds: string[];
}

function portKind(type: CableTerminationType): PortKind {
  if (type === CableTerminationType.CIRCUIT_TERMINATION) {
    throw new BadRequestException('Circuit terminations are deleted with their circuit');
  }
  return PORT_KINDS[type];
}

/** Cables with an end on another supplier's live port: the ones `CableRecord.cableOwnedBy` hides from the caller. */
async function foreignCables(
  client: Prisma.TransactionClient,
  cableIds: string[],
  ownEnds: PortEnd[],
  supplierId: string,
): Promise<Set<string>> {
  if (cableIds.length === 0) return new Set();
  const own = new Set(ownEnds.map(portRefKey));
  const ends = await client.cableTermination.findMany({
    where: { cableId: { in: cableIds } },
    select: { cableId: true, terminationType: true, terminationId: true },
  });
  const farEnds = ends.filter((end) => !own.has(portRefKey(end)));
  const { foreign } = await portOwnership(client, farEnds, supplierId);
  return new Set(farEnds.filter((end) => foreign.has(portRefKey(end))).map((end) => end.cableId));
}

/** A rear port's mapped front ports go with it (their FK would refuse the delete), and so do their cables. */
async function findAttachments(
  client: Prisma.TransactionClient,
  type: CableTerminationType,
  id: string,
  supplierId: string,
): Promise<Attachments> {
  const frontPorts =
    type === CableTerminationType.REAR_PORT
      ? await client.frontPort.findMany({
          where: { rearPortId: id },
          select: { id: true, device: { select: { supplierId: true } } },
        })
      : [];
  const ownEnds: PortEnd[] = [
    { terminationType: type, terminationId: id },
    ...frontPorts.map((port) => ({ terminationType: CableTerminationType.FRONT_PORT, terminationId: port.id })),
  ];
  const terminations = await client.cableTermination.findMany({ where: { OR: ownEnds }, select: { cableId: true } });
  const cableIds = [...new Set(terminations.map((end) => end.cableId))];
  const sharedCables = await foreignCables(client, cableIds, ownEnds, supplierId);
  const ips =
    type === CableTerminationType.INTERFACE
      ? await client.ipAddress.findMany({
          where: { interfaceId: id, deletedAt: null },
          select: { id: true, organizationId: true },
        })
      : [];
  return {
    cableIds,
    frontPortIds: frontPorts.map((port) => port.id),
    ipIds: ips.map((ip) => ip.id),
    foreign: [
      { recordType: 'cable', count: sharedCables.size },
      { recordType: 'front-port', count: frontPorts.filter((port) => port.device.supplierId !== supplierId).length },
      { recordType: 'ip-address', count: ips.filter((ip) => ip.organizationId !== supplierId).length },
    ],
  };
}

const refusalOf = (attachments: Attachments) => crossOrganizationRefusal('This port', attachments.foreign);

function impactOf({ cableIds, frontPortIds, ipIds }: Attachments): DeleteImpactItem[] {
  const items: DeleteImpactItem[] = [
    { recordType: 'cable', count: cableIds.length, permission: DCIM_DELETE },
    { recordType: 'front-port', count: frontPortIds.length, permission: DCIM_DELETE },
    { recordType: 'ip-address', count: ipIds.length, permission: IPAM_DELETE },
  ];
  return items.filter((item) => item.count > 0);
}

const permissionsOf = (items: DeleteImpactItem[]) => [DCIM_DELETE, ...items.map((item) => item.permission)];

const ipRows = async (tx: Prisma.TransactionClient, ids: string[]): Promise<IpAddress[]> =>
  ids.length > 0 ? tx.ipAddress.findMany({ where: { id: { in: ids } } }) : [];

/** What a plain interface delete does through `retireIpsOnInterfaces`, with the update pinned to the caller's org. */
async function retireIps(tx: Prisma.TransactionClient, ids: string[], organizationId: string): Promise<string[]> {
  if (ids.length === 0) return [];
  await tx.ipAddress.updateMany({
    where: { id: { in: ids }, organizationId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  return releasePrimaryIpSlots(tx, ids);
}

/** A cable has no tenant column: it is the caller's because this transaction found every end of it on their ports. */
async function removeCables(tx: Prisma.TransactionClient, ids: string[]): Promise<RemovedRecord[]> {
  if (ids.length === 0) return [];
  const cables = await tx.cable.findMany({
    where: { id: { in: ids } },
    include: { terminations: { select: { cableSide: true, terminationType: true, terminationId: true } } },
  });
  await tx.tagAssignment.deleteMany({ where: { objectType: TagObjectType.CABLE, objectId: { in: ids } } });
  await tx.cable.deleteMany({ where: { id: { in: ids } } });
  return cables.map((cable) => ({
    table: 'Cable',
    resource: 'dcim',
    id: cable.id,
    label: cableLabel(cable),
    before: changelogSnapshot(cable),
    after: null,
  }));
}

async function removeFrontPorts(
  tx: Prisma.TransactionClient,
  ids: string[],
  supplierId: string,
): Promise<RemovedRecord[]> {
  if (ids.length === 0) return [];
  const where = { id: { in: ids }, device: { supplierId } };
  const ports = await tx.frontPort.findMany({ where });
  await tx.tagAssignment.deleteMany({ where: { objectType: FRONT_PORT_TABLE.tagObjectType, objectId: { in: ids } } });
  await tx.frontPort.deleteMany({ where });
  return ports.map((port) => ({
    table: 'FrontPort',
    resource: 'dcim',
    id: port.id,
    label: port.name,
    before: changelogSnapshot(port),
    after: null,
  }));
}

@Injectable()
export class PortCascadeService {
  constructor(
    private readonly audit: CascadeDeleteAudit,
    private readonly contextService: ContextService,
    @Logger(PortCascadeService.name) private readonly logger: LoggerService,
  ) {}

  async impact(slug: Exclude<CablePortSlug, 'circuit-termination'>, id: string): Promise<DeleteImpact> {
    const type = CABLE_PORT_TYPE_BY_SLUG[slug];
    await portKind(type).find(id);
    const supplierId = this.contextService.organizationId;
    const attachments = await findAttachments(ActiveRecordRegistry.client, type, id, supplierId);
    return { permission: DCIM_DELETE, removes: impactOf(attachments), refusal: refusalOf(attachments) };
  }

  /** Removes the port with its cable and everything else attached to it, in one serializable transaction. */
  async forceDelete(type: CableTerminationType, id: string): Promise<ForcedPortDelete> {
    const kind = portKind(type);
    const supplierId = this.contextService.organizationId;
    const handles = this.audit.requirePermissions([DCIM_DELETE]);
    const port = await kind.find(id);
    const attached = await findAttachments(ActiveRecordRegistry.client, type, id, supplierId);
    const refusal = refusalOf(attached);
    if (refusal) throw new ConflictException(refusal);
    const planned = impactOf(attached);
    handles.push(...this.audit.requirePermissions(permissionsOf(planned).filter((key) => key !== DCIM_DELETE)));

    const { removed, releasedDeviceIds } = await runSerializable(
      ActiveRecordRegistry.client,
      async (tx) => {
        const attachments = await findAttachments(tx, type, id, supplierId);
        const raced = refusalOf(attachments);
        if (raced) throw new ConflictException(raced);
        this.audit.assertPermitted(permissionsOf(impactOf(attachments)));
        const ipsBefore = await ipRows(tx, attachments.ipIds);
        const releasedDeviceIds = await retireIps(tx, attachments.ipIds, supplierId);
        const cables = await removeCables(tx, attachments.cableIds);
        const frontPorts = await removeFrontPorts(tx, attachments.frontPortIds, supplierId);
        await deleteObjectTagAssignments(tx, kind.tagObjectType, id);
        const row = await kind.remove(tx, id, supplierId);
        const ipsAfter = new Map((await ipRows(tx, attachments.ipIds)).map((ip) => [ip.id, ip]));
        const ips = ipsBefore.map((ip): RemovedRecord => {
          const retired = ipsAfter.get(ip.id);
          return {
            table: 'IpAddress',
            resource: 'ipam',
            id: ip.id,
            label: ip.address,
            before: changelogSnapshot(ip),
            after: retired ? changelogSnapshot(retired) : null,
          };
        });
        const root: RemovedRecord = {
          table: kind.table,
          resource: 'dcim',
          id,
          label: row.name,
          before: changelogSnapshot(row),
          after: null,
        };
        const all = [root, ...cables, ...frontPorts, ...ips];
        await this.audit.recordChangelog(tx, all);
        await this.audit.recordEvents(tx, all, root);
        return { removed: all, releasedDeviceIds };
      },
      () => new ConflictException(PORT_DELETE_RACE_MESSAGE),
    );
    this.audit.supersede(handles);

    const cascade = describeDeleteImpact(planned);
    const actor = this.contextService.buildAuditPayload();
    this.logger.log(
      `${kind.table} ${id} force-deleted${cascade ? ` with ${cascade}` : ''} (${removed.length} records) | actor=${actor.triggeredByEmail} (${actor.triggeredBy})`,
    );
    return { deviceId: port.data.deviceId, releasedDeviceIds };
  }
}
