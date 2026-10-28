import { Injectable } from '@nestjs/common';
import { InterfaceType, ZoneEastWestNetworkType } from '@repo/database';
import { isZeroGuid, normalizeGuid, toSysfsGuid } from '@repo/utils';
import type { CollectorContext, CollectorHandler, DeviceMutation, InterfaceUpsert } from '../collector.types';
import { type IbDataInput, ibDataSchema, ibPortSchema, infinibandZonePortSchema } from './ib_data.schema';

const INFINIBAND_TYPE_BY_GENERATION: Record<string, InterfaceType> = {
  XDR: InterfaceType.INFINIBAND_XDR,
  NDR: InterfaceType.INFINIBAND_NDR,
  HDR: InterfaceType.INFINIBAND_HDR,
  EDR: InterfaceType.INFINIBAND_EDR,
  FDR: InterfaceType.INFINIBAND_FDR,
};

// Fallback keyed on the card's rated speed when the rate string names no generation.
const INFINIBAND_TYPE_BY_GBPS: Record<number, InterfaceType> = {
  800: InterfaceType.INFINIBAND_XDR,
  400: InterfaceType.INFINIBAND_NDR,
  200: InterfaceType.INFINIBAND_HDR,
  100: InterfaceType.INFINIBAND_EDR,
  56: InterfaceType.INFINIBAND_FDR,
};

const GENERATION_TOKEN = /\b(XDR|NDR|HDR|EDR|FDR)\b/i;

function toLinkType(raw: string | null | undefined): InterfaceUpsert['linkType'] {
  const linkType = (raw ?? '').toLowerCase();
  return linkType === 'infiniband' ? 'INFINIBAND' : linkType === 'ethernet' ? 'ETHERNET' : null;
}

// The rate string ("200 Gb/sec (2X NDR)") names the generation even on a lane-reduced link; it only labels the
// port, membership in a partition keys on linkType.
export function infinibandType(rate: string | null | undefined, maxSpeedGbps: number | null): InterfaceType | null {
  const generation = rate ? GENERATION_TOKEN.exec(rate)?.[1]?.toUpperCase() : undefined;
  if (generation !== undefined) return INFINIBAND_TYPE_BY_GENERATION[generation] ?? null;
  return maxSpeedGbps ? (INFINIBAND_TYPE_BY_GBPS[maxSpeedGbps] ?? null) : null;
}

@Injectable()
export class IbDataHandler implements CollectorHandler<IbDataInput> {
  readonly name = 'ib_data' as const;
  readonly schema = ibDataSchema;

  async handle(input: IbDataInput, ctx?: CollectorContext): Promise<DeviceMutation> {
    const infinibandZone = ctx?.zoneEastWestNetworkType === ZoneEastWestNetworkType.INFINIBAND;
    const interfaces: InterfaceUpsert[] = [];
    const warnings: string[] = [];
    const seenNames = new Set<string>();

    input.forEach((raw, idx) => {
      if (infinibandZone) {
        const parsed = infinibandZonePortSchema.safeParse(raw);
        if (!parsed.success) {
          warnings.push(`ib_data[${idx}] malformed`);
          return;
        }
        const port = parsed.data;
        if (seenNames.has(port.mlx5_name)) {
          warnings.push(
            `ib_data[${idx}] ${port.mlx5_name} reported more than once; one port per mlx5 device is expected`,
          );
        }
        seenNames.add(port.mlx5_name);
        const linkType = toLinkType(port.link_type);
        const maxSpeedGbps = port.max_speed_gbps ?? null;
        const guid = storedGuid(port.guid, port.mlx5_name, idx, warnings);
        const nodeGuid = normalizeGuid(port.node_guid);
        if (guid !== null && nodeGuid !== null && normalizeGuid(guid) !== nodeGuid) {
          warnings.push(
            `ib_data[${idx}] ${port.mlx5_name} port GUID ${guid} differs from node GUID ${toSysfsGuid(nodeGuid)}; the port GUID is stored`,
          );
        }
        interfaces.push({
          name: port.mlx5_name,
          guid,
          linkType,
          type: linkType === 'INFINIBAND' ? infinibandType(port.speed, maxSpeedGbps) : null,
          portState: port.port_state ?? null,
          pciDeviceId: port.pci_device_id ?? null,
          maxSpeedGbps,
          linkOperUp: port.link_oper_up ?? null,
          linkPhysicalUp: port.link_physical_up ?? null,
          keepStoredValues: true,
        });
        return;
      }

      const parsed = ibPortSchema.safeParse(raw);
      if (!parsed.success) {
        warnings.push(`ib_data[${idx}] malformed`);
        return;
      }
      const port = parsed.data;
      const hex = normalizeGuid(port.guid);
      interfaces.push({
        name: port.mlx5_name,
        guid: hex === null ? port.guid : toSysfsGuid(hex),
        linkType: toLinkType(port.link_type),
        portState: port.port_state ?? null,
        pciDeviceId: port.pci_device_id ?? null,
        maxSpeedGbps: port.max_speed_gbps ?? null,
        linkOperUp: port.link_oper_up ?? null,
        linkPhysicalUp: port.link_physical_up ?? null,
      });
    });

    return {
      upserts: interfaces.length ? { interfaces } : undefined,
      warnings: warnings.length ? warnings : undefined,
    };
  }
}

// An unreadable GUID keeps the stored one; a value that is not a GUID, or the all-zero GUID an SR-IOV virtual
// function reports, is treated the same way rather than stored.
function storedGuid(raw: string | null, name: string, idx: number, warnings: string[]): string | null {
  if (raw === null) return null;
  const hex = normalizeGuid(raw);
  if (hex === null) {
    warnings.push(`ib_data[${idx}] ${name} reports "${raw}", which is not a 64-bit GUID; kept the stored GUID`);
    return null;
  }
  if (isZeroGuid(hex)) {
    warnings.push(`ib_data[${idx}] ${name} reports the all-zero GUID of a virtual function; kept the stored GUID`);
    return null;
  }
  return toSysfsGuid(hex);
}
