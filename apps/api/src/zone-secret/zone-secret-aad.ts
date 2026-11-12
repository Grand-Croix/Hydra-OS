// Zone secrets have no device: the AAD device-id slot, the reveal job and the stash key carry `zone-<zoneId>` instead.
const ZONE_SECRET_AAD_PREFIX = 'zone-';

export function zoneSecretAadDeviceId(zoneId: string): string {
  return `${ZONE_SECRET_AAD_PREFIX}${zoneId}`;
}

export function zoneIdFromAadDeviceId(aadDeviceId: string): string | null {
  return aadDeviceId.startsWith(ZONE_SECRET_AAD_PREFIX) ? aadDeviceId.slice(ZONE_SECRET_AAD_PREFIX.length) : null;
}
