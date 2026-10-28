import {
  generateZoneAclPassword,
  ZONE_ACL_USERNAME_PREFIX,
  zoneAclRuleTokens,
  zoneAclUsername,
  zoneIdFromAclUsername,
} from '../zone-redis-acl';

const ZONE_ID = 'zone-123';

describe('zone acl username scheme', () => {
  it('builds a prefixed username', () => {
    expect(zoneAclUsername(ZONE_ID)).toBe(`${ZONE_ACL_USERNAME_PREFIX}${ZONE_ID}`);
  });

  it('extracts zone ids only from managed usernames', () => {
    expect(zoneIdFromAclUsername(zoneAclUsername(ZONE_ID))).toBe(ZONE_ID);
    expect(zoneIdFromAclUsername('default')).toBeNull();
    expect(zoneIdFromAclUsername('some-other-user')).toBeNull();
  });
});

describe('zoneAclRuleTokens', () => {
  it('emits the fixed key/channel/command rule set for the zone', () => {
    expect(zoneAclRuleTokens(ZONE_ID)).toEqual([
      `~${ZONE_ID}:*`,
      '~results:*',
      `&${ZONE_ID}:*`,
      '&results:*',
      '+@all',
      '-@admin',
      '-@dangerous',
      '+keys',
      '+info',
    ]);
  });
});

describe('generateZoneAclPassword', () => {
  const randomInt = (max: number): number => Math.floor(Math.random() * max);

  it('satisfies the 24-char terraform policy across many draws', () => {
    for (let i = 0; i < 50; i++) {
      const password = generateZoneAclPassword(randomInt);
      expect(password).toHaveLength(24);
      expect(password.match(/[a-z]/g)?.length ?? 0).toBeGreaterThanOrEqual(7);
      expect(password.match(/[A-Z]/g)?.length ?? 0).toBeGreaterThanOrEqual(7);
      expect(password.match(/[0-9]/g)?.length ?? 0).toBeGreaterThanOrEqual(7);
      expect(password.match(/[!#$&*+\-=?_~]/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(password).toMatch(/^[a-zA-Z0-9!#$&*+\-=?_~]+$/);
    }
  });
});
