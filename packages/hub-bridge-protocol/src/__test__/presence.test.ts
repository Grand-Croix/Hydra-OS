import { describe, expect, it } from 'vitest';

import { BridgePresenceHashSchema } from '../presence.js';

const HASH = {
  instance_id: 'bridge-a',
  is_leader: 'True',
  brokkr_worker_version: '1.4.0',
  brokkr_live_version: '2026.10.01',
  registered_at: '1760000000.25',
  interfaces_json: '[]',
  active_plugins_json: '[]',
  dhcp_standby_health: 'null',
};

describe('BridgePresenceHashSchema', () => {
  it('parses the hash a bridge writes', () => {
    expect(BridgePresenceHashSchema.parse(HASH)).toEqual(HASH);
  });

  it('accepts a hash with only instance_id', () => {
    expect(BridgePresenceHashSchema.parse({ instance_id: 'bridge-a' })).toEqual({ instance_id: 'bridge-a' });
  });

  it('drops a field it does not declare', () => {
    expect(BridgePresenceHashSchema.parse({ ...HASH, newer_field: 'dropped' })).toEqual(HASH);
  });

  it.each([{}, { instance_id: '' }])('rejects %j', (hash) => {
    expect(BridgePresenceHashSchema.safeParse(hash).success).toBe(false);
  });
});
