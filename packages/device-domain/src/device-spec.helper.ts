import {
  Cpu,
  Deployment,
  DeviceRole,
  DeviceStatus,
  EgressType,
  Gpu,
  Interface,
  IpAddress,
  MemoryConfig,
  StorageDrive,
} from '@repo/database';
import { formatIpAddress, mapStatusToDeploymentStatus, pickBmcMac } from '@repo/utils';
import { isIP } from 'node:net';
import { z } from 'zod';
import { DeviceZoneRowSchema } from './device-core.query';
import { DevicePrimaryIpsRowSchema, type DevicePrimaryIpsRow } from './device-primary-ips';
import { projectHardwareSummary, type HardwareSummary } from './hardware-summary.projection';

export const DeviceSpecColumnsSchema = z.object({
  id: z.string(),
  name: z.string(),
  nickname: z.string().nullable(),
  // Declared so active-record Zod strip doesn't drop it from role aggregates.
  // `.optional()` keeps pre-column device fixtures parsing.
  internalName: z.string().nullable().optional(),
  systemSerial: z.string().nullable(),
  chassisSerial: z.string().nullable(),
  serial: z.string().nullable(),
  baseboardSerial: z.string().nullable(),
  systemUuid: z.string().nullable(),
  productSku: z.string().nullable(),
  assetTag: z.string().nullable(),

  role: z.nativeEnum(DeviceRole).nullable(),
  status: z.nativeEnum(DeviceStatus),

  egressType: z.nativeEnum(EgressType).nullable(),

  architecture: z.string().nullable(),
  // Declared so list reads that parse through this schema don't strip the BMC next-boot override
  // (null → default pxe); the detail path skips the parse.
  ipmiBootDeviceOverride: z.string().nullable().optional(),
  uefiBoot: z.boolean().nullable(),
  secureBootEnabled: z.boolean().nullable(),
  iommuEnabled: z.boolean().nullable(),
  sriovEnabled: z.boolean().nullable(),

  zoneId: z.string().nullable(),
  zone: DeviceZoneRowSchema.partial()
    .extend({ name: z.string(), region: z.object({ name: z.string() }).nullable() })
    .nullable()
    .optional(),
  supplierId: z.string().nullable(),
  deviceModelId: z.string().nullable(),

  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),

  interfaces: z
    .custom<(Interface & { ipAddresses: (IpAddress & { natOutside?: Pick<IpAddress, 'address'>[] })[] })[]>()
    .optional(),
  cpus: z.custom<Cpu[]>().optional(),
  gpus: z.custom<Gpu[]>().optional(),
  storageDrives: z.custom<StorageDrive[]>().optional(),
  memoryConfig: z.custom<MemoryConfig | null>().optional(),
  ...DevicePrimaryIpsRowSchema.shape,
});

export type DeviceSpecColumns = z.infer<typeof DeviceSpecColumnsSchema>;

type DataIpAddress = NonNullable<DeviceSpecColumns['interfaces']>[number]['ipAddresses'][number];

function slotHost(slot: DevicePrimaryIpsRow['primaryIp4']): string | null {
  return slot && !slot.deletedAt ? formatIpAddress(slot.address) : null;
}

export class DeviceSpecHelper {
  static egressType(device: Partial<DeviceSpecColumns>): EgressType | null {
    return device.egressType ?? device.zone?.defaultEgressType ?? null;
  }

  // The stored slots win; the interface guess stays for devices whose slots the import has not backfilled.
  static ipv4(device: Partial<DeviceSpecColumns>): string {
    return slotHost(device.primaryIp4) ?? DeviceSpecHelper.firstDataIp(device, 4) ?? '';
  }

  static ipv6(device: Partial<DeviceSpecColumns>): string {
    return slotHost(device.primaryIp6) ?? DeviceSpecHelper.firstDataIp(device, 6) ?? '';
  }

  // The MAC of the NIC owning the data address: the stored primary slot's NIC first (ipv4()/ipv6()
  // report that address), then NAT-mapped, then IPv4, then any addressed; ties keep row order.
  static mac(device: Partial<DeviceSpecColumns>): string | null {
    const nics = (device.interfaces ?? []).filter((i) => !i.mgmtOnly && i.macAddress);
    const owning = (match: (ip: DataIpAddress) => boolean) => nics.find((i) => (i.ipAddresses ?? []).some(match));
    for (const slot of [device.primaryIp4, device.primaryIp6]) {
      if (!slot || slot.deletedAt) continue;
      const owner = owning((ip) => ip.id === slot.id);
      if (owner) return owner.macAddress ?? null;
    }
    const nic =
      owning((ip) => Boolean(ip.natOutside?.length)) ??
      owning((ip) => isIP(ip.address.split('/')[0] ?? '') === 4) ??
      owning(() => true) ??
      nics[0];
    return nic?.macAddress ?? null;
  }

  static ipmiMac(device: Partial<DeviceSpecColumns>): string | null {
    return pickBmcMac(device.interfaces ?? [])?.macAddress ?? null;
  }

  static ipmiIp(device: Partial<DeviceSpecColumns>): string | null {
    return (
      slotHost(device.oobIp) ?? DeviceSpecHelper.firstInterfaceIp(device.interfaces, { mgmtOnly: true, family: 4 })
    );
  }

  // The private half of the ipv4() slot; falls back to the first mapped-else-first data IPv4.
  static privateIpv4(device: Partial<DeviceSpecColumns>): string | null {
    // Public/Private: ipv4() already shows the host address; unclassified: ipv4 is unverified
    if (DeviceSpecHelper.egressType(device) !== EgressType.NAT) return null;
    const shown = slotHost(device.primaryIp4);
    if (shown) {
      for (const iface of device.interfaces ?? []) {
        if (iface.mgmtOnly) continue;
        for (const ipAddress of iface.ipAddresses ?? []) {
          const host = ipAddress.address.split('/')[0] ?? '';
          if (isIP(host) !== 4) continue;
          if (host === shown) return host;
          const outsideHost = ipAddress.natOutside?.[0]?.address.split('/')[0] ?? '';
          if (outsideHost === shown) return host;
        }
      }
    }
    let fallback: string | null = null;
    for (const iface of device.interfaces ?? []) {
      if (iface.mgmtOnly) continue;
      for (const ipAddress of iface.ipAddresses ?? []) {
        const host = ipAddress.address.split('/')[0] ?? '';
        if (isIP(host) !== 4) continue;
        if (ipAddress.natOutside?.length) return host;
        fallback ??= host;
      }
    }
    return fallback;
  }

  protected static firstDataIp(device: Partial<DeviceSpecColumns>, family: 4 | 6): string | null {
    // a NAT host's private address is never shown; Private/Public/unclassified show it when unmapped
    const natOnly = DeviceSpecHelper.egressType(device) === EgressType.NAT;
    for (const iface of device.interfaces ?? []) {
      if (iface.mgmtOnly) continue;
      for (const ipAddress of iface.ipAddresses ?? []) {
        const address = ipAddress.natOutside?.[0]?.address ?? (natOnly ? null : ipAddress.address);
        if (!address) continue;
        const host = address.split('/')[0] ?? '';
        if (isIP(host) === family) return host;
      }
    }
    return null;
  }

  protected static firstInterfaceIp(
    interfaces: Partial<DeviceSpecColumns>['interfaces'],
    opts: { mgmtOnly: boolean; family: 4 | 6 },
  ): string | null {
    for (const iface of interfaces ?? []) {
      if (iface.mgmtOnly !== opts.mgmtOnly) continue;
      for (const { address } of iface.ipAddresses ?? []) {
        const host = address.split('/')[0] ?? '';
        if (isIP(host) === opts.family) return host;
      }
    }
    return null;
  }

  static hardwareSummary(device: Partial<DeviceSpecColumns>): HardwareSummary {
    return projectHardwareSummary({
      cpus: device.cpus ?? [],
      gpus: device.gpus ?? [],
      storageDrives: device.storageDrives ?? [],
      memoryConfig: device.memoryConfig ?? null,
    });
  }

  static specs(device: Partial<DeviceSpecColumns>) {
    const hw = DeviceSpecHelper.hardwareSummary(device);
    const { cpuPhysicalCount, cpuCoreCount, cpuThreadCount } = hw;

    return {
      cpu: {
        coresPerCpu: cpuCoreCount && cpuPhysicalCount ? cpuCoreCount / cpuPhysicalCount : null,
        count: cpuPhysicalCount,
        model: hw.cpuModel,
        threadsPerCore: cpuThreadCount && cpuCoreCount ? cpuThreadCount / cpuCoreCount : null,
        threadsPerCpu: cpuThreadCount && cpuPhysicalCount ? cpuThreadCount / cpuPhysicalCount : null,
        totalCores: cpuCoreCount,
        totalThreads: cpuThreadCount,
      },
      gpu: {
        count: hw.gpuCount,
        model: hw.gpuModel,
      },
      memory: {
        total: hw.memoryGb,
      },
      storage: {
        hddCount: hw.hddCount,
        hddSize: hw.hddSize,
        nvmeCount: hw.nvmeCount,
        nvmeSize: hw.nvmeSize,
        ssdCount: hw.ssdCount,
        ssdSize: hw.ssdSize,
        total: (hw.hddSize ?? 0) + (hw.nvmeSize ?? 0) + (hw.ssdSize ?? 0),
      },
    };
  }

  static region(device: Partial<DeviceSpecColumns>): string {
    // A zone that has no region yet still tells the customer where the hardware sits.
    return device.zone?.region?.name ?? device.zone?.name ?? '';
  }

  static zoneName(device: Partial<DeviceSpecColumns>): string {
    return device.zone?.name ?? '';
  }

  static status(device: Partial<DeviceSpecColumns>, activeDeployment?: Deployment | null): string {
    const statusStr = (device.status ?? 'active').toLowerCase();

    if (activeDeployment) {
      return mapStatusToDeploymentStatus(statusStr);
    }

    return statusStr;
  }
}
