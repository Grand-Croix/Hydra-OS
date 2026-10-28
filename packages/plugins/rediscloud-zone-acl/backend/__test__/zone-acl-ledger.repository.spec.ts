import type { PluginDb } from '@hydrahost/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

import { ZoneAclLedgerRepository } from '../zone-acl-ledger.repository';

function makeDb() {
  const db = {
    $queryRawUnsafe: vi.fn(),
    $executeRawUnsafe: vi.fn().mockResolvedValue(1),
  };
  const asPluginDb: PluginDb = db;
  return { db, repo: new ZoneAclLedgerRepository(asPluginDb) };
}

const validRow = {
  zoneId: 'zone-1',
  userId: 'user-9',
  roleId: 'role-9',
  ruleId: 'rule-9',
  wrappedPassword: 'wrapped-pw',
  wrappedEncKey: 'wrapped-key',
  state: 'active',
};

describe('ZoneAclLedgerRepository', () => {
  it('findByZoneId issues a parametrized SELECT and parses the row', async () => {
    const { db, repo } = makeDb();
    db.$queryRawUnsafe.mockResolvedValue([validRow]);

    const result = await repo.findByZoneId('zone-1');

    expect(result).toEqual(validRow);
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('WHERE zone_id = $1');
    expect(sql).toContain('plugin_rediscloud_zone_acl.zone_acl_ledger');
    expect(params).toEqual(['zone-1']);
  });

  it('findByZoneId returns null when no row exists', async () => {
    const { db, repo } = makeDb();
    db.$queryRawUnsafe.mockResolvedValue([]);

    await expect(repo.findByZoneId('zone-1')).resolves.toBeNull();
  });

  it('listAll parses the full result set', async () => {
    const { db, repo } = makeDb();
    db.$queryRawUnsafe.mockResolvedValue([validRow, { ...validRow, zoneId: 'zone-2', state: 'torn_down' }]);

    const rows = await repo.listAll();

    expect(rows).toHaveLength(2);
    expect(rows[1].state).toBe('torn_down');
  });

  it('findByZoneId parses a torn-down row with null ids and wrapped columns', async () => {
    const { db, repo } = makeDb();
    const tornDownRow = {
      zoneId: 'zone-1',
      userId: null,
      roleId: null,
      ruleId: null,
      wrappedPassword: null,
      wrappedEncKey: null,
      state: 'torn_down',
    };
    db.$queryRawUnsafe.mockResolvedValue([tornDownRow]);

    const result = await repo.findByZoneId('zone-1');

    expect(result).toEqual(tornDownRow);
    expect(result?.state).toBe('torn_down');
  });

  it('throws when a DB row is malformed', async () => {
    const { db, repo } = makeDb();
    db.$queryRawUnsafe.mockResolvedValue([{ ...validRow, state: 'bogus' }]);

    await expect(repo.findByZoneId('zone-1')).rejects.toThrow();
  });

  it('upsertProvisioned passes each value positionally and issues ON CONFLICT', async () => {
    const { db, repo } = makeDb();

    await repo.upsertProvisioned({
      zoneId: 'zone-1',
      userId: 'user-9',
      roleId: 'role-9',
      ruleId: 'rule-9',
      wrappedPassword: 'wrapped-pw',
      wrappedEncKey: 'wrapped-key',
    });

    const [sql, ...params] = db.$executeRawUnsafe.mock.calls[0];
    expect(sql).toContain('INSERT INTO plugin_rediscloud_zone_acl.zone_acl_ledger');
    expect(sql).toContain('ON CONFLICT (zone_id) DO UPDATE SET');
    expect(sql).toContain("state = 'active'");
    expect(params).toEqual(['zone-1', 'user-9', 'role-9', 'rule-9', 'wrapped-pw', 'wrapped-key']);
    expect(sql).not.toContain('wrapped-pw');
  });

  it('markTornDown nulls the id and wrapped columns and sets state', async () => {
    const { db, repo } = makeDb();

    await repo.markTornDown('zone-1');

    const [sql, ...params] = db.$executeRawUnsafe.mock.calls[0];
    expect(sql).toContain("state = 'torn_down'");
    expect(sql).toContain('user_id = NULL');
    expect(sql).toContain('role_id = NULL');
    expect(sql).toContain('rule_id = NULL');
    expect(sql).toContain('wrapped_password = NULL');
    expect(sql).toContain('wrapped_enc_key = NULL');
    expect(sql).toContain('WHERE zone_id = $1');
    expect(params).toEqual(['zone-1']);
  });
});
