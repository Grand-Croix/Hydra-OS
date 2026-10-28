import { isIpv4, isNetworkAddress, isValidIpv4Cidr } from './ipv4';
import { ipv6ToBigInt } from './ipv6';

export interface PrefixListRuleSemantics {
  prefix?: string | null;
  ge?: number | null;
  le?: number | null;
}

interface ParsedPrefix {
  version: 4 | 6;
  prefixLength: number;
  maximumPrefixLength: 32 | 128;
}

export type PrefixListRuleField = 'prefix' | 'ge' | 'le';

/** Why a rule is invalid and which field the message belongs to, so forms and schemas anchor it alike. */
export interface PrefixListRuleViolation {
  field: PrefixListRuleField;
  message: string;
}

const INVALID_CIDR = 'Prefix must be valid CIDR notation';
const HOST_BITS_SET = 'Prefix must be a network address (no host bits set)';

const at = (field: PrefixListRuleField, message: string): PrefixListRuleViolation => ({ field, message });

/** Why a prefix-list rule is not valid for a list of the given family, or null when it is. */
export function prefixListRuleViolation(
  rule: PrefixListRuleSemantics,
  family: string | null,
): PrefixListRuleViolation | null {
  const { prefix, ge = null, le = null } = rule;
  if (!prefix) {
    return ge != null || le != null ? at('prefix', 'A prefix is required when ge or le is set') : null;
  }

  const parsed = parsePrefixCidr(prefix);
  if (typeof parsed === 'string') return at('prefix', parsed);

  const expectedVersion = family === 'ipv4' ? 4 : family === 'ipv6' ? 6 : null;
  if (expectedVersion !== null && parsed.version !== expectedVersion) {
    return at('prefix', `Prefix must use the ${family} address family`);
  }
  if (ge != null && ge < parsed.prefixLength) return at('ge', 'ge must be greater than or equal to the prefix length');
  if (le != null && le < parsed.prefixLength) return at('le', 'le must be greater than or equal to the prefix length');
  if (ge != null && ge > parsed.maximumPrefixLength) return at('ge', `ge cannot exceed ${parsed.maximumPrefixLength}`);
  if (le != null && le > parsed.maximumPrefixLength) return at('le', `le cannot exceed ${parsed.maximumPrefixLength}`);
  if (ge != null && le != null && ge > le) return at('le', 'ge must be less than or equal to le');
  return null;
}

function parsePrefixCidr(value: string): ParsedPrefix | string {
  const [address, lengthText, ...rest] = value.split('/');
  if (!address || lengthText === undefined || rest.length > 0) return INVALID_CIDR;

  if (isIpv4(address)) {
    if (!isValidIpv4Cidr(value)) return INVALID_CIDR;
    if (!isNetworkAddress(value)) return HOST_BITS_SET;
    return { version: 4, prefixLength: Number(lengthText), maximumPrefixLength: 32 };
  }

  // Digits only, like the ipv4 path: Number() would also accept "1e1" or " 64".
  if (!/^\d{1,3}$/.test(lengthText)) return INVALID_CIDR;
  const prefixLength = Number(lengthText);
  const bits = address.includes(':') ? ipv6ToBigInt(address) : null;
  if (bits === null || prefixLength > 128) return INVALID_CIDR;

  const hostBits = BigInt(128 - prefixLength);
  if (bits !== (bits >> hostBits) << hostBits) return HOST_BITS_SET;

  return { version: 6, prefixLength, maximumPrefixLength: 128 };
}
