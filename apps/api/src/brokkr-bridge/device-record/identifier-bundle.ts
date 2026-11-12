import { pickBmcMac, pickDataMac } from '@repo/utils';
import { isHardwarePlaceholder } from '../discovery/collectors/hardware-string';
import type { IpxeIdentifierBundle } from '../types/render-request.types';

interface IdentifierSource {
  serial?: string | null;
  systemSerial?: string | null;
  systemUuid?: string | null;
  chassisSerial?: string | null;
  baseboardSerial?: string | null;
  interfaces?: ReadonlyArray<{
    macAddress?: string | null;
    mgmtOnly?: boolean | null;
    ipAddresses?: ReadonlyArray<unknown> | null;
  }> | null;
}

export type IdentifierBundle = IpxeIdentifierBundle & {
  interface_macs?: string[];
};

// Omit empty fields (presence feeds the placeholderIdFromBundle hash); interface_macs lets pointer rotation repoint a stale placeholder MAC pointer to the real device.
export function identifierBundleFor(device: IdentifierSource): IdentifierBundle {
  const bundle: IdentifierBundle = {};

  const interfaces = device.interfaces ?? [];
  const dataMac = usableIdentifier(pickDataMac(interfaces)?.macAddress);
  const bmcMac = usableIdentifier(pickBmcMac(interfaces)?.macAddress);
  const systemUuid = usableIdentifier(device.systemUuid);
  const serial = usableIdentifier(device.systemSerial) || usableIdentifier(device.serial);
  const chassisSerial = usableIdentifier(device.chassisSerial);
  const boardSerial = usableIdentifier(device.baseboardSerial);
  if (dataMac) bundle.mac = dataMac;
  if (bmcMac) bundle.ipmi_mac = bmcMac;
  if (systemUuid) bundle.system_uuid = systemUuid;
  if (serial) bundle.serial = serial;
  if (chassisSerial) bundle.chassis_serial = chassisSerial;
  if (boardSerial) bundle.board_serial = boardSerial;

  const interfaceMacs = interfaces
    .map((iface) => usableIdentifier(iface.macAddress))
    .filter((mac): mac is string => mac !== undefined);
  if (interfaceMacs.length > 0) {
    bundle.interface_macs = [...new Set(interfaceMacs)];
  }

  return bundle;
}

export function usableIdentifier(value: string | null | undefined): string | undefined {
  if (value == null || isHardwarePlaceholder(value)) return undefined;
  return value;
}
