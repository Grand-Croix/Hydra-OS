import { describe, expect, it } from 'vitest';
import { prefixTreeRowsSql } from './index';

describe('prefixTreeRowsSql', () => {
  it('scopes a tenant read to its organization, VRF and zone', () => {
    const sql = prefixTreeRowsSql({ organizationId: 'org-1', vrfId: 'vrf-1', zoneId: 'zone-1' });

    expect(sql.sql).toContain('p."organizationId" = ?');
    expect(sql.sql).toContain('p."vrfId" = ?');
    expect(sql.sql).toContain('p."zoneId" = ?');
    expect(sql.values).toEqual(['org-1', 'vrf-1', 'zone-1']);
  });

  it('reads a subtree across organizations for the admin scope', () => {
    const sql = prefixTreeRowsSql({ organizationId: null, rootId: 'root-1' });

    expect(sql.sql).not.toContain('p."organizationId" = ?');
    expect(sql.sql).toContain('p.prefix <<= r.prefix');
    expect(sql.values).toEqual(['root-1']);
  });

  it('derives each parent from CIDR containment in the same VRF', () => {
    const { sql } = prefixTreeRowsSql({ organizationId: null, zoneId: 'zone-1' });

    expect(sql).toContain('c.prefix >> p.prefix');
    expect(sql).toContain('ORDER BY masklen(c.prefix) DESC');
  });

  it('counts used addresses by host, so a wide stored mask does not hide them from the tree usedCount', () => {
    const { sql } = prefixTreeRowsSql({ organizationId: null, zoneId: 'zone-1' });

    expect(sql).toContain('host(ip.address)::inet <<= p.prefix');
    expect(sql).not.toContain('ip.address <<= p.prefix');
  });
});
