const GUID_DIGITS = 16;
const GUID_HEX_PATTERN = /^[0-9a-f]{16}$/;
const SHORT_HEX_PATTERN = /^[0-9a-f]{1,16}$/;

export const INFINIBAND_GUID_SYSFS_PATTERN = /^[0-9a-f]{4}(:[0-9a-f]{4}){3}$/;

const ZERO_GUID = '0'.repeat(GUID_DIGITS);

// Sources disagree on the separators: sysfs prints "a088:c203:00e1:01ff", UFM prints "a088c20300e101ff"
// or "0xa088c20300e101ff". Only the numeric "0x" form may drop leading zeros (the old Mellanox OUI 0x0002c9
// starts with them), so only it is left-padded; anything else that is not 64 bits of hex is null, never truncated.
export function normalizeGuid(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const lowered = value.trim().toLowerCase();
  const numeric = lowered.startsWith('0x');
  const stripped = (numeric ? lowered.slice(2) : lowered).replace(/[:.-]/g, '');
  if (GUID_HEX_PATTERN.test(stripped)) return stripped;
  if (numeric && SHORT_HEX_PATTERN.test(stripped)) return stripped.padStart(GUID_DIGITS, '0');
  return null;
}

export function toSysfsGuid(hex: string): string {
  const normalized = normalizeGuid(hex);
  if (normalized === null) throw new Error(`"${hex}" is not a 64-bit GUID`);
  return normalized.match(/.{4}/g)?.join(':') ?? normalized;
}

export function isZeroGuid(value: string | null | undefined): boolean {
  return normalizeGuid(value) === ZERO_GUID;
}

export function isValidGuid(value: string | null | undefined): boolean {
  const normalized = normalizeGuid(value);
  return normalized !== null && normalized !== ZERO_GUID;
}

export function guidsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeGuid(a);
  return left !== null && left === normalizeGuid(b);
}

// Every spelling a stored row might carry, so a lookup finds rows written before the sysfs form was canonical.
export function guidStorageForms(value: string | null | undefined): string[] {
  const hex = normalizeGuid(value);
  return hex === null ? [] : [toSysfsGuid(hex), hex, `0x${hex}`];
}
