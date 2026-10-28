export function ipv6ToBigInt(address: string): bigint | null {
  if (address.includes('.')) return null;

  let groups: string[];
  if (address.includes('::')) {
    if (address.indexOf('::') !== address.lastIndexOf('::')) return null;
    const [left = '', right = ''] = address.split('::');
    const leftGroups = left === '' ? [] : left.split(':');
    const rightGroups = right === '' ? [] : right.split(':');
    const missing = 8 - leftGroups.length - rightGroups.length;
    if (missing < 1) return null;
    groups = [...leftGroups, ...Array.from({ length: missing }, () => '0'), ...rightGroups];
  } else {
    groups = address.split(':');
  }
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-fA-F]{1,4}$/.test(group))) return null;

  return groups.reduce((acc, group) => (acc << 16n) + BigInt(Number.parseInt(group, 16)), 0n);
}
