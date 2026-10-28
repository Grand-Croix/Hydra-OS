import type { Connection, DcimInterface, DcimInterfaceDetail } from '@repo/api-client';
import type { TagSummaryRow } from '@repo/tags';
import { deviceRoleSummary, nameSummary } from 'src/common/summary-select';
import type { InterfaceRecord } from './interface.record';

type Member = NonNullable<InterfaceRecord['data']['children']>[number];

function member({ id, name, type, enabled }: Member) {
  return { id, name, type, enabled };
}

export class InterfacePresenter {
  // The `as` bridges the nominal Prisma-enum vs api-client-zod-enum gap; the values are string-equal.
  static toResponse(record: InterfaceRecord, tags: TagSummaryRow[], connection: Connection): DcimInterface {
    const src = record.data;
    return {
      id: src.id,
      name: src.name,
      type: src.type,
      enabled: src.enabled,
      mtu: src.mtu,
      macAddress: src.macAddress,
      speed: src.speed,
      mgmtOnly: src.mgmtOnly,
      markConnected: src.markConnected,
      untagged: src.untagged,
      mode: src.mode,
      description: src.description,
      linkType: src.linkType,
      guid: src.guid,
      portState: src.portState,
      maxSpeedGbps: src.maxSpeedGbps,
      pciDeviceId: src.pciDeviceId,
      lldpNeighborName: src.lldpNeighborName,
      lldpNeighborPort: src.lldpNeighborPort,
      lldpNeighborDescr: src.lldpNeighborDescr,
      lldpNeighborMgmtIp: src.lldpNeighborMgmtIp,
      driver: src.driver,
      operstate: src.operstate,
      linkOperUp: src.linkOperUp,
      linkPhysicalUp: src.linkPhysicalUp,
      deviceId: src.deviceId,
      device: deviceRoleSummary(src.device),
      lagId: src.lagId,
      lag: nameSummary(src.lag),
      parentId: src.parentId,
      parent: nameSummary(src.parent),
      // Explicit projection: ts-rest does not validate responses, so widening the include would leak IpAddress columns.
      ipAddresses: (src.ipAddresses ?? []).map(({ id, address, status, dnsName, vrf }) => ({
        id,
        address,
        status,
        dnsName,
        vrf: nameSummary(vrf),
      })),
      tags,
      ...connection,
      occupied: connection.occupied || src.markConnected,
      createdAt: src.createdAt,
      updatedAt: src.updatedAt,
    } as DcimInterface;
  }

  static toDetail(record: InterfaceRecord, tags: TagSummaryRow[], connection: Connection): DcimInterfaceDetail {
    return {
      ...this.toResponse(record, tags, connection),
      children: (record.data.children ?? []).map(member),
      lagMembers: (record.data.lagMembers ?? []).map(member),
    };
  }
}
