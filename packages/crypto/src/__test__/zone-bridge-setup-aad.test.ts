import { describe, expect, it } from 'vitest';

import { ZONE_BRIDGE_SETUP_AAD_VERSION, zoneBridgeSetupAad } from '../zone-bridge-setup-aad';

const ZONE_ID = '123e4567-e89b-12d3-a456-426614174000';

describe('zoneBridgeSetupAad', () => {
  it('serializes the canonical sorted form (same convention as deviceSecretAad)', () => {
    const aad = zoneBridgeSetupAad({ zoneId: ZONE_ID, column: 'secretIdEncrypted' });
    expect(aad.toString('utf8')).toBe(
      `{"aad_v":${ZONE_BRIDGE_SETUP_AAD_VERSION},"column":"secretIdEncrypted","purpose":"zone-bridge-setup","zone_id":"${ZONE_ID}"}`,
    );
  });

  it('is deterministic for identical fields', () => {
    const a = zoneBridgeSetupAad({ zoneId: ZONE_ID, column: 'sshPrivateKeyEncrypted' });
    const b = zoneBridgeSetupAad({ zoneId: ZONE_ID, column: 'sshPrivateKeyEncrypted' });
    expect(a.equals(b)).toBe(true);
  });

  it('differs across zones and across columns', () => {
    const base = zoneBridgeSetupAad({ zoneId: ZONE_ID, column: 'userPasswordEncrypted' });
    expect(base.equals(zoneBridgeSetupAad({ zoneId: 'other-zone', column: 'userPasswordEncrypted' }))).toBe(false);
    expect(base.equals(zoneBridgeSetupAad({ zoneId: ZONE_ID, column: 'ipmiPasswordEncrypted' }))).toBe(false);
  });

  it('rejects an empty zoneId', () => {
    expect(() => zoneBridgeSetupAad({ zoneId: '', column: 'secretIdEncrypted' })).toThrow(/zoneId/);
  });
});
