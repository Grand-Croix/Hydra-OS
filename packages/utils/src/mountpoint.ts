export const ENCRYPT_RESTRICTED_MOUNTPOINTS = ['/', '/home', '/tmp', '/usr', '/var'] as const;

const RESTRICTED: ReadonlySet<string> = new Set(ENCRYPT_RESTRICTED_MOUNTPOINTS);

export function isEncryptRestrictedMountpoint(mountpoint: string | null | undefined): boolean {
  if (!mountpoint) return false;
  return RESTRICTED.has(mountpoint);
}
