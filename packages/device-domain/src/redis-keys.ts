// Spoke-written keys the hub and admin read; segments mirror apps/zctrl/src/common/redis/redis-keys.ts
export const deviceRedisKeys = {
  dhcpLease: (zoneId: string, ip: string): string => `${zoneId}:dhcp:lease:${ip}`,
  dhcpLeaseRevoke: (zoneId: string, ip: string): string => `${zoneId}:dhcp:lease-revoke:${ip}`,
  dhcpPxeDecision: (zoneId: string, mac: string): string => `${zoneId}:dhcp:pxe:${mac}`,
  ipxeChainHit: (zoneId: string, mac: string): string => `${zoneId}:ipxe:chain:${mac}`,
  ipxeGiveUp: (zoneId: string, mac: string): string => `${zoneId}:ipxe:giveup:${mac}`,
  discoveryPendingFor: (zoneId: string, mac: string): string => `${zoneId}:discovery:pending:${mac}`,
  discoveryFetch: (zoneId: string, mac: string): string => `${zoneId}:discovery:fetch:${mac}`,
  discoveryIso: (zoneId: string, deviceId: string): string => `${zoneId}:discovery:iso:${deviceId}`,
  liveContact: (zoneId: string, ip: string): string => `${zoneId}:live:contact:${ip}`,
  liveSession: (zoneId: string, mac: string): string => `${zoneId}:live:session:${mac}`,
  // The zone controller's own health snapshot (plain JSON, 600 s TTL on the spoke side)
  deviceHealthSnapshot: (zoneId: string, deviceId: string): string => `${zoneId}:device-health:${deviceId}`,
};
