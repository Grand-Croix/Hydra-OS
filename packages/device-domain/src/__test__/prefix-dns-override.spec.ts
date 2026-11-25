// The DNS-override rules the hub and admin PUT routes share.
import { describe, expect, it } from 'vitest';
import {
  DNS_OVERRIDE_ZONE_REQUIRED_MESSAGE,
  DNS_SERVE_IPV4_ONLY_MESSAGE,
  dnsOverrideSetSql,
  dnsOverrideTarget,
  setsDnsOverride,
} from '../prefix-dns-override';

describe('prefix DNS override rules', () => {
  const v4 = { cidr: '10.0.0.0/24', zoneId: 'zone-1' };

  it('treats only null with an empty list as a clear', () => {
    expect(setsDnsOverride({ serveDns: null, upstreamOverride: [] })).toBe(false);
    expect(setsDnsOverride({ serveDns: false, upstreamOverride: [] })).toBe(true);
    expect(setsDnsOverride({ serveDns: null, upstreamOverride: ['1.1.1.1'] })).toBe(true);
  });

  it('allows an override on a zone-scoped IPv4 prefix', () => {
    expect(dnsOverrideTarget(v4, { serveDns: true, upstreamOverride: [] })).toEqual({ ok: true, zoneId: 'zone-1' });
  });

  it('refuses serving DNS on an IPv6 prefix but allows its upstream override', () => {
    const v6 = { cidr: '2001:db8::/64', zoneId: 'zone-1' };
    expect(dnsOverrideTarget(v6, { serveDns: true, upstreamOverride: [] })).toEqual({
      ok: false,
      refusal: DNS_SERVE_IPV4_ONLY_MESSAGE,
    });
    expect(dnsOverrideTarget(v6, { serveDns: false, upstreamOverride: ['1.1.1.1'] })).toEqual({
      ok: true,
      zoneId: 'zone-1',
    });
  });

  it('refuses an override on a zone-less prefix', () => {
    expect(dnsOverrideTarget({ ...v4, zoneId: null }, { serveDns: false, upstreamOverride: [] })).toEqual({
      ok: false,
      refusal: DNS_OVERRIDE_ZONE_REQUIRED_MESSAGE,
    });
  });

  it('writes both columns', () => {
    const sql = dnsOverrideSetSql({ serveDns: true, upstreamOverride: ['1.1.1.1'] });
    expect(sql.sql).toContain('"dnsServeDns" = ?');
    expect(sql.sql).toContain('"dnsUpstreamOverride" = ?::text[]');
    expect(sql.values).toEqual([true, ['1.1.1.1']]);
  });
});
