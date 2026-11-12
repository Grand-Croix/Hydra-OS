import { describe, expect, it } from 'vitest';
import {
  BgpPeerGroupSchema,
  BgpSessionListQuerySchema,
  BgpSessionSchema,
  CreateBgpSessionRequestSchema,
  CreatePrefixListRuleRequestSchema,
  PrefixListListItemSchema,
  PrefixListSchema,
  UpdatePrefixListRuleRequestSchema,
} from '../bgp';

const SESSION_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const DEVICE_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const ASN_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const IP_ID = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const PEER_GROUP_ID = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const PREFIX_LIST_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const ORG_ID = '11111111-1111-1111-1111-111111111111';
const RULE_ID = '22222222-2222-2222-2222-222222222222';
const AT = '2026-10-01T00:00:00.000Z';

const baseSession = {
  id: SESSION_ID,
  name: 'Ark-Transit-A',
  status: 'ACTIVE',
  description: null,
  deviceId: DEVICE_ID,
  localAsnId: ASN_ID,
  remoteAsnId: ASN_ID,
  localAddressId: IP_ID,
  remoteAddressId: IP_ID,
  peerGroupId: PEER_GROUP_ID,
  prefixListInId: PREFIX_LIST_ID,
  prefixListOutId: null,
  circuitId: SESSION_ID,
  organizationId: ORG_ID,
  device: { id: DEVICE_ID, name: 'softgate-1', role: 'Router' },
  localAsn: { id: ASN_ID, asn: 4200001006 },
  remoteAsn: { id: ASN_ID, asn: 65010 },
  localAddress: { id: IP_ID, address: '10.0.0.1/31' },
  remoteAddress: { id: IP_ID, address: '10.0.0.0/31' },
  peerGroup: { id: PEER_GROUP_ID, name: 'ark-transit-peer-group' },
  prefixListIn: { id: PREFIX_LIST_ID, name: 'transit-in' },
  prefixListOut: null,
  circuit: { id: SESSION_ID, cid: 'Ark-Transit-A' },
  organization: { id: ORG_ID, name: 'Hydra Host' },
  createdAt: AT,
  updatedAt: AT,
};

const baseRule = {
  id: RULE_ID,
  action: 'permit',
  prefix: '10.0.0.0/8',
  ge: 24,
  le: 32,
  sequence: 10,
  prefixListId: PREFIX_LIST_ID,
  createdAt: AT,
  updatedAt: AT,
};

const basePrefixList = {
  id: PREFIX_LIST_ID,
  name: 'transit-in',
  description: null,
  family: 'ipv4',
  organizationId: ORG_ID,
  organization: { id: ORG_ID, name: 'Hydra Host' },
  rules: [baseRule],
  sessionCount: 2,
  createdAt: AT,
  updatedAt: AT,
};

describe('BgpSessionSchema', () => {
  it('nests a summary beside every foreign key', () => {
    expect(BgpSessionSchema.safeParse(baseSession).success).toBe(true);
  });

  it('rejects a session missing a nested summary', () => {
    const { device: _device, ...withoutDevice } = baseSession;
    expect(BgpSessionSchema.safeParse(withoutDevice).success).toBe(false);
  });

  it('rejects an asn summary that carries extra columns', () => {
    const leaky = { ...baseSession, localAsn: { ...baseSession.localAsn, description: 'x' } };
    expect(BgpSessionSchema.safeParse(leaky).success).toBe(false);
  });

  it('accepts a device summary without a role', () => {
    const unassigned = { ...baseSession, device: { id: DEVICE_ID, name: 'new-box', role: null } };
    expect(BgpSessionSchema.safeParse(unassigned).success).toBe(true);
  });
});

describe('CreateBgpSessionRequestSchema', () => {
  it('accepts a null, omitted, blank or set description', () => {
    expect(CreateBgpSessionRequestSchema.safeParse({ name: 'edge-1', description: null }).success).toBe(true);
    expect(CreateBgpSessionRequestSchema.safeParse({ name: 'edge-1' }).success).toBe(true);
    expect(CreateBgpSessionRequestSchema.parse({ name: 'edge-1', description: '  ' }).description).toBe('');
    expect(CreateBgpSessionRequestSchema.parse({ name: 'edge-1', description: ' transit ' }).description).toBe(
      'transit',
    );
  });

  it('rejects a non-string description', () => {
    expect(CreateBgpSessionRequestSchema.safeParse({ name: 'edge-1', description: 7 }).success).toBe(false);
  });
});

describe('BgpSessionListQuerySchema', () => {
  it('accepts the zone, asn and prefix list filters', () => {
    const parsed = BgpSessionListQuerySchema.parse({ zoneId: ORG_ID, asnId: ASN_ID, prefixListId: PREFIX_LIST_ID });
    expect(parsed).toMatchObject({ zoneId: ORG_ID, asnId: ASN_ID, prefixListId: PREFIX_LIST_ID });
  });

  it('accepts the circuit filter', () => {
    expect(BgpSessionListQuerySchema.parse({ circuitId: SESSION_ID })).toMatchObject({ circuitId: SESSION_ID });
  });
});

describe('BgpPeerGroupSchema', () => {
  it('carries the organization summary and session count', () => {
    const group = {
      id: PEER_GROUP_ID,
      name: 'ark-transit-peer-group',
      description: null,
      organizationId: ORG_ID,
      organization: { id: ORG_ID, name: 'Hydra Host' },
      sessionCount: 3,
      createdAt: AT,
      updatedAt: AT,
    };
    expect(BgpPeerGroupSchema.safeParse(group).success).toBe(true);
    expect(BgpPeerGroupSchema.safeParse({ ...group, sessionCount: -1 }).success).toBe(false);
  });
});

describe('PrefixListSchema', () => {
  it('nests ordered rules with counts', () => {
    expect(PrefixListSchema.safeParse(basePrefixList).success).toBe(true);
  });

  it('rejects a family outside ipv4 and ipv6', () => {
    expect(PrefixListSchema.safeParse({ ...basePrefixList, family: 'ipx' }).success).toBe(false);
  });

  it('rejects a rule action outside permit and deny', () => {
    const rules = [{ ...baseRule, action: 'drop' }];
    expect(PrefixListSchema.safeParse({ ...basePrefixList, rules }).success).toBe(false);
  });
});

describe('PrefixListListItemSchema', () => {
  it('carries a rule count instead of the rules', () => {
    const { rules: _rules, ...listFields } = basePrefixList;
    const parsed = PrefixListListItemSchema.parse({ ...basePrefixList, ruleCount: 1 });
    expect(parsed.ruleCount).toBe(1);
    expect(parsed).not.toHaveProperty('rules');
    expect(PrefixListListItemSchema.safeParse(listFields).success).toBe(false);
  });
});

describe('prefix list rule requests', () => {
  it('requires a prefix when ge or le is set', () => {
    const result = CreatePrefixListRuleRequestSchema.safeParse({
      action: 'permit',
      sequence: 10,
      ge: 24,
      prefixListId: PREFIX_LIST_ID,
    });
    expect(result.success).toBe(false);
  });

  it('rejects ge above le on update', () => {
    const result = UpdatePrefixListRuleRequestSchema.safeParse({ prefix: '10.0.0.0/8', ge: 32, le: 24 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['le']);
  });

  it('anchors a create violation to the field it concerns', () => {
    const base = { action: 'permit', sequence: 0, prefixListId: PREFIX_LIST_ID };
    const missingPrefix = CreatePrefixListRuleRequestSchema.safeParse({ ...base, ge: 24 });
    const geTooLow = CreatePrefixListRuleRequestSchema.safeParse({ ...base, prefix: '10.0.0.0/16', ge: 8 });

    expect(missingPrefix.error?.issues[0]?.path).toEqual(['prefix']);
    expect(geTooLow.error?.issues[0]?.path).toEqual(['ge']);
  });

  it('accepts a partial update that sets only a bound', () => {
    expect(UpdatePrefixListRuleRequestSchema.safeParse({ ge: 24 }).success).toBe(true);
    expect(UpdatePrefixListRuleRequestSchema.safeParse({ le: 24 }).success).toBe(true);
  });

  it('accepts a bounded rule', () => {
    const result = CreatePrefixListRuleRequestSchema.safeParse({
      action: 'deny',
      sequence: 0,
      prefix: '10.0.0.0/8',
      ge: 24,
      le: 32,
      prefixListId: PREFIX_LIST_ID,
    });
    expect(result.success).toBe(true);
  });
});
