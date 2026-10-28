import { DeviceRole } from '@repo/database';

// Exhaustive by construction (Record<DeviceRole, …>) so a new role fails the build here.
// `null` = no netplan family branches on the role; `shouldVlanTag` reads it as "do not tag".
const NETPLAN_ROLE_SLUG: Record<DeviceRole, string | null> = {
  [DeviceRole.Server]: 'marketplace-hosts',
  [DeviceRole.Bridge]: 'brokkr-bridge',

  // No host netplan — see the note above before giving any of these a slug.
  [DeviceRole.NetworkSwitch]: null,
  [DeviceRole.Switch]: null,
  [DeviceRole.Router]: null,
  [DeviceRole.PDU]: null,
  [DeviceRole.CDU]: null,
  [DeviceRole.RackBrush]: null,
  [DeviceRole.PatchPanel]: null,
};

/** Returns null for an unset role, and for roles with no host netplan. */
export function mapRoleToNetplanSlug(role: DeviceRole | null): string | null {
  return role === null ? null : NETPLAN_ROLE_SLUG[role];
}

/** Whether the device renders with one of the bridge families. */
export function roleGetsBridge(role: DeviceRole | null): boolean {
  return role === DeviceRole.Bridge;
}
