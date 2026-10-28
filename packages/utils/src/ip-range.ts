import { ipv4ToInt } from './ipv4';
import { ipv6ToBigInt } from './ipv6';
import { isRecord } from './type-guards';

function hostToBigInt(address: string): bigint | null {
  const host = address.split('/')[0] ?? '';
  const ipv4 = ipv4ToInt(host);
  return ipv4 === null ? ipv6ToBigInt(host) : BigInt(ipv4);
}

/** Inclusive address count between two hosts (a mask suffix is ignored), as a decimal string because IPv6 counts overflow a number. */
export function ipRangeSize(start: string, end: string): string | null {
  const first = hostToBigInt(start);
  const last = hostToBigInt(end);
  return first === null || last === null ? null : (last - first + 1n).toString();
}

export function ipRangeLabel(range: { start: string; end: string }): string {
  return `${range.start} – ${range.end}`;
}

/** Detail-route breadcrumb from untyped loader data; falls back to the noun while the range loads. */
export function ipRangeBreadcrumb(data: unknown): string {
  return isRecord(data) && typeof data.start === 'string' && typeof data.end === 'string'
    ? ipRangeLabel({ start: data.start, end: data.end })
    : 'IP Range';
}

/** "3 of 10 (30%)"; only the used count shows when the size is unknown or too large to print as a number. */
export function ipRangeUtilization(range: { size: string | null; usedCount: number }): string | null {
  if (range.size === null) return null;
  const size = Number(range.size);
  const used = range.usedCount.toLocaleString();
  if (!Number.isSafeInteger(size)) return `${used} used`;
  const percent = Math.round((range.usedCount / size) * 1000) / 10;
  return `${used} of ${size.toLocaleString()} (${percent}%)`;
}
