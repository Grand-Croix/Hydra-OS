import { describe, expect, it } from 'vitest';

import { ZONE_ZCTRL_SETUP_AAD_VERSION, zoneZctrlSetupAad } from '../zone-zctrl-setup-aad';

const ZONE_ID = '123e4567-e89b-12d3-a456-426614174000';

describe('zoneZctrlSetupAad', () => {
  it('serializes the canonical sorted form (same convention as deviceSecretAad)', () => {
    const aad = zoneZctrlSetupAad({ zoneId: ZONE_ID, column: 'secretIdEncrypted' });
    expect(aad.toString('utf8')).toBe(
      `{"aad_v":${ZONE_ZCTRL_SETUP_AAD_VERSION},"column":"secretIdEncrypted","purpose":"zone-bridge-setup","zone_id":"${ZONE_ID}"}`,
    );
  });

  it('is deterministic for identical fields', () => {
    const a = zoneZctrlSetupAad({ zoneId: ZONE_ID, column: 'sshPrivateKeyEncrypted' });
    const b = zoneZctrlSetupAad({ zoneId: ZONE_ID, column: 'sshPrivateKeyEncrypted' });
    expect(a.equals(b)).toBe(true);
  });

  it('differs across zones and across columns', () => {
    const base = zoneZctrlSetupAad({ zoneId: ZONE_ID, column: 'userPasswordEncrypted' });
    expect(base.equals(zoneZctrlSetupAad({ zoneId: 'other-zone', column: 'userPasswordEncrypted' }))).toBe(false);
    expect(base.equals(zoneZctrlSetupAad({ zoneId: ZONE_ID, column: 'ipmiPasswordEncrypted' }))).toBe(false);
  });

  it('rejects an empty zoneId', () => {
    expect(() => zoneZctrlSetupAad({ zoneId: '', column: 'secretIdEncrypted' })).toThrow(/zoneId/);
  });
});
