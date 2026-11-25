import { describe, expect, it } from 'vitest';

import { rediscloudZoneAclManifest } from '../../plugin';
import { REDISCLOUD_ACTIONS, REDISCLOUD_RESOURCE } from '../../permissions';

// Every key the controller checks via requirePermission() must also be declared in the manifest
// and granted to operator, or it's unknown to the catalog and nobody actually holds it.
const KEYS = Object.values(REDISCLOUD_ACTIONS).map((action) => `${REDISCLOUD_RESOURCE}:${action}`);

describe('rediscloudZoneAclManifest permissions', () => {
  it('declares exactly the REDISCLOUD_ACTIONS keys in the manifest permissions array', () => {
    const declared = new Set((rediscloudZoneAclManifest.permissions ?? []).map((p) => `${p.resource}:${p.action}`));
    expect(declared).toEqual(new Set(KEYS));
  });

  it('grants exactly the REDISCLOUD_ACTIONS keys to the operator role', () => {
    const granted = new Set(rediscloudZoneAclManifest.roleGrants?.operator ?? []);
    expect(granted).toEqual(new Set(KEYS));
  });
});
