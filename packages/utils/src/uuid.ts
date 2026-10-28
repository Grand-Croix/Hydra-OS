const UUID_HEX_REGEX = /^[0-9a-f]{32}$/;

function uuidHex(value: string): string | null {
  const hex = value.trim().replace(/-/g, '').toLowerCase();
  return UUID_HEX_REGEX.test(hex) ? hex : null;
}

function hyphenate(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function reverseOctets(hex: string): string {
  const octets: string[] = [];
  for (let i = 0; i < hex.length; i += 2) octets.unshift(hex.slice(i, i + 2));
  return octets.join('');
}

// SMBIOS stores the first three fields little-endian, so firmware that prints them raw renders
// aabbccdd-eeff-0011-... as ddccbbaa-ffee-1100-...; both forms name the same machine
export function uuidVariants(uuid: string): string[] {
  const hex = uuidHex(uuid);
  if (hex === null) return [];
  const canonical = hyphenate(hex);
  const swapped = hyphenate(
    reverseOctets(hex.slice(0, 8)) + reverseOctets(hex.slice(8, 12)) + reverseOctets(hex.slice(12, 16)) + hex.slice(16),
  );
  return canonical === swapped ? [canonical] : [canonical, swapped];
}
