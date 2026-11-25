import { describe, expect, it } from 'vitest';

import { LEDGER_KINDS } from '../../ledger-kinds';

import {
  GrantRequestSchema,
  LedgerRowSchema,
  NetbirdGroupSchema,
  NetbirdNetworkResourceListSchema,
  NetbirdNetworkResourceSchema,
  NetbirdRouterListSchema,
  ReconcileKindSchema,
} from '../../schemas';

const ZONE = '33333333-3333-4333-8333-333333333333';

function requestWith(ttlHours: number) {
  return GrantRequestSchema.safeParse({ zoneId: ZONE, ttlHours });
}

describe('GrantRequestSchema', () => {
  // NetBird's POST /api/setup-keys requires expires_in >= 86400s (24h): docs.netbird.io/ipa/resources/setup-keys
  it.each([1, 2, 12, 23])("rejects a %i-hour request as below NetBird's 24-hour floor", (ttlHours) => {
    const result = requestWith(ttlHours);

    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.join('.') === 'ttlHours');
      expect(issue?.message).toMatch(/at least 24/i);
    }
  });

  it.each([24, 48, 168])('accepts a %i-hour request at or above the 24-hour floor', (ttlHours) => {
    const result = requestWith(ttlHours);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.ttlHours).toBe(ttlHours);
    }
  });

  it('still rejects a request above the 168-hour (7-day) ceiling', () => {
    const result = requestWith(169);

    expect(result.success).toBe(false);
  });
});

describe('NetbirdGroupSchema.resources', () => {
  it('accepts {id, type} refs, null and absent, and rejects bare ids', () => {
    expect(
      NetbirdGroupSchema.parse({ id: 'g', name: 'n', resources: [{ id: 'r', type: 'subnet' }] }).resources,
    ).toEqual([{ id: 'r', type: 'subnet' }]);
    expect(NetbirdGroupSchema.parse({ id: 'g', name: 'n', resources: null }).resources).toBeNull();
    expect(NetbirdGroupSchema.parse({ id: 'g', name: 'n' }).resources).toBeUndefined();
    expect(NetbirdGroupSchema.safeParse({ id: 'g', name: 'n', resources: ['r'] }).success).toBe(false);
  });
});

describe('NetbirdNetworkResourceSchema', () => {
  it('carries description and enabled when NetBird sends them', () => {
    const parsed = NetbirdNetworkResourceSchema.parse({
      id: 'r',
      name: 'a1b2c3-mgmt-10.0.0.0/24',
      description: 'bmc',
      address: '10.0.0.0/24',
      enabled: false,
      groups: null,
    });

    expect(parsed).toEqual({
      id: 'r',
      name: 'a1b2c3-mgmt-10.0.0.0/24',
      description: 'bmc',
      address: '10.0.0.0/24',
      enabled: false,
      groups: null,
    });
  });

  it('accepts null for an empty resource or router listing', () => {
    expect(NetbirdNetworkResourceListSchema.parse(null)).toBeNull();
    expect(NetbirdRouterListSchema.parse(null)).toBeNull();
  });
});

describe('NetbirdGroupSchema.issued', () => {
  it('keeps the issued value through the parse', () => {
    expect(NetbirdGroupSchema.parse({ id: 'g', name: 'platform', issued: 'jwt' })).toMatchObject({ issued: 'jwt' });
  });

  it.each([
    { id: 'g', name: 'g' },
    { id: 'g', name: 'g', issued: null },
  ])('accepts a group with no issued value %#', (group) => {
    expect(NetbirdGroupSchema.safeParse(group).success).toBe(true);
  });
});

describe('LedgerRowSchema.kind', () => {
  it('pins the ledger kinds, so adding or dropping one is a deliberate change here', () => {
    expect(LEDGER_KINDS).toEqual([
      'zoneGroup',
      'bridgeGroup',
      'hostsGroup',
      'network',
      'router',
      'policyBridgeHosts',
      'policySupport',
      'policyHydraAdmins',
      'bridgeRole',
      'bridgeSetupKey',
    ]);
  });

  it.each(LEDGER_KINDS)('parses a %s row', (kind) => {
    const row = LedgerRowSchema.parse({
      id: '00000000-0000-4000-8000-000000000000',
      zoneId: ZONE,
      kind,
      externalId: 'external',
      createdAt: '2026-08-21T00:00:00.000Z',
      updatedAt: '2026-08-24T00:00:00.000Z',
    });

    expect(row.kind).toBe(kind);
  });

  it('rejects an unknown kind', () => {
    expect(
      LedgerRowSchema.safeParse({
        id: '00000000-0000-4000-8000-000000000000',
        zoneId: ZONE,
        kind: 'peerGroup',
        externalId: 'external',
        createdAt: '2026-08-21T00:00:00.000Z',
        updatedAt: '2026-08-21T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });
});

describe('ReconcileKindSchema', () => {
  it('names every ledger kind but bridgeRole, and networkResource', () => {
    expect(ReconcileKindSchema.options).toEqual([
      'zoneGroup',
      'bridgeGroup',
      'hostsGroup',
      'network',
      'router',
      'policyBridgeHosts',
      'policySupport',
      'policyHydraAdmins',
      'bridgeSetupKey',
      'networkResource',
    ]);
  });
});
