import { intToIpv4, networkBase, parseCidr } from './ipv4';
import { isRecord } from './type-guards';

/** Usable addresses in a CIDR as a decimal string; IPv4 drops network and broadcast below /31, IPv6 counts every address. */
export function prefixSize(cidr: string): string | null {
  const [network, maskText] = cidr.split('/');
  if (!network || !maskText) return null;
  const bits = network.includes(':') ? 128 : 32;
  const mask = Number(maskText);
  if (!Number.isInteger(mask) || mask < 0 || mask > bits) return null;
  const total = 1n << BigInt(bits - mask);
  return (bits === 32 && mask <= 30 ? total - 2n : total).toString();
}

/** Percent of the usable addresses in use, two decimals; null when the size is unknown or zero. */
export function prefixUtilizationPercent(size: string | null, used: number): number | null {
  if (size === null || size === '0') return null;
  const basisPoints = (BigInt(used) * 10_000n) / BigInt(size);
  return Number(basisPoints) / 100;
}

/** Detail-route breadcrumb from untyped loader data; falls back to the noun while the prefix loads. */
export function prefixBreadcrumb(data: unknown): string {
  return isRecord(data) && typeof data.prefix === 'string' ? data.prefix : 'Prefix';
}

function ipv4Block(cidr: string): { start: number; end: number } | null {
  const parsed = parseCidr(cidr);
  const start = networkBase(cidr);
  if (parsed === null || start === null) return null;
  return { start, end: start + 2 ** (32 - parsed.prefix) - 1 };
}

/** First aligned /targetMask block inside `parent` that overlaps none of `taken`; null when the parent is full or not IPv4. */
export function nextFreeIpv4Prefix(parent: string, taken: string[], targetMask: number): string | null {
  const container = ipv4Block(parent);
  if (container === null) return null;
  const used = taken.flatMap((cidr) => ipv4Block(cidr) ?? []);
  const blockSize = 2 ** (32 - targetMask);
  for (let start = container.start; start + blockSize - 1 <= container.end; start += blockSize) {
    const end = start + blockSize - 1;
    if (!used.some((block) => start <= block.end && end >= block.start)) {
      return `${intToIpv4(start)}/${targetMask}`;
    }
  }
  return null;
}
