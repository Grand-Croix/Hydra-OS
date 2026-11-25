/**
 * Serializes registration-token mints for a zone across the hub and the admin panel. Both MUST call this — a
 * Postgres advisory lock only serializes byte-identical keys, so a second literal lets two unused tokens coexist.
 */
export const zoneMintLockKey = (zoneId: string): string => `zone_mint:${zoneId}`;
