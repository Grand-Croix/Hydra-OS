import type { PrefixDnsOverride } from '@repo/api-client';
import { Prisma } from '@repo/database';
import { isIPv4 } from 'node:net';

export const DNS_SERVE_IPV4_ONLY_MESSAGE =
  'DNS serving can only be enabled on an IPv4 prefix (IPv6 prefixes are not served).';
export const DNS_OVERRIDE_ZONE_REQUIRED_MESSAGE =
  'DNS overrides can only be set on a zone-scoped prefix. Assign this prefix to a zone first.';

/** Only a full clear (null + empty list) is not an override: it skips the zone checks and lock, so a tombstoned zone stays clearable. */
export function setsDnsOverride(input: PrefixDnsOverride): boolean {
  return input.serveDns !== null || input.upstreamOverride.length > 0;
}

export type DnsOverrideTarget = { ok: true; zoneId: string } | { ok: false; refusal: string };

/** The zone an override on this prefix is written under, or why it cannot be. Zone liveness is checked under the zone lock by the caller. */
export function dnsOverrideTarget(
  prefix: { cidr: string; zoneId: string | null },
  input: PrefixDnsOverride,
): DnsOverrideTarget {
  if (input.serveDns === true && !isIPv4(prefix.cidr.split('/')[0] ?? '')) {
    return { ok: false, refusal: DNS_SERVE_IPV4_ONLY_MESSAGE };
  }
  if (prefix.zoneId === null) {
    return { ok: false, refusal: DNS_OVERRIDE_ZONE_REQUIRED_MESSAGE };
  }
  return { ok: true, zoneId: prefix.zoneId };
}

/** The SET list that writes the DNS-override columns of Prefix. */
export function dnsOverrideSetSql(input: PrefixDnsOverride): Prisma.Sql {
  return Prisma.sql`
    "dnsServeDns" = ${input.serveDns},
    "dnsUpstreamOverride" = ${input.upstreamOverride}::text[]`;
}
