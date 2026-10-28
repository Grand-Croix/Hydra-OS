// Spoke-written boot markers keyed by the canonical PXE MAC; segments mirror apps/bridge/src/common/redis/redis-keys.ts
export const deviceRedisKeys = {
  dhcpPxeDecision: (zoneId: string, mac: string): string => `${zoneId}:dhcp:pxe:${mac}`,
  ipxeChainHit: (zoneId: string, mac: string): string => `${zoneId}:ipxe:chain:${mac}`,
  ipxeGiveUp: (zoneId: string, mac: string): string => `${zoneId}:ipxe:giveup:${mac}`,
  discoveryPendingFor: (zoneId: string, mac: string): string => `${zoneId}:discovery:pending:${mac}`,
  discoveryFetch: (zoneId: string, mac: string): string => `${zoneId}:discovery:fetch:${mac}`,
  discoveryIso: (zoneId: string, deviceId: string): string => `${zoneId}:discovery:iso:${deviceId}`,
  liveContact: (zoneId: string, ip: string): string => `${zoneId}:live:contact:${ip}`,
  liveSession: (zoneId: string, mac: string): string => `${zoneId}:live:session:${mac}`,
  // The bridge's own health snapshot (plain JSON, 600 s TTL on the spoke side)
  deviceHealthSnapshot: (zoneId: string, deviceId: string): string => `${zoneId}:device-health:${deviceId}`,
};
