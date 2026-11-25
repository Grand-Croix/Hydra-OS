export const ZONE_CONFIG_GENERATION_KEY = 'config:gen';

export const zoneConfigGenerationKey = (zoneId: string): string => `${zoneId}:${ZONE_CONFIG_GENERATION_KEY}`;

const SCANNED_PREFIX_ATOM = /^prefix:[^:]+:config:(dhcp|dns|vrrp)$/;
const SCANNED_REVOKE_MARKER_PREFIX = 'dhcp:lease-revoke:';

// the key families that bridges find by SCAN; a write of one must move the zone config generation
export function isScannedConfigKey(unprefixedKey: string): boolean {
  return SCANNED_PREFIX_ATOM.test(unprefixedKey) || unprefixedKey.startsWith(SCANNED_REVOKE_MARKER_PREFIX);
}
