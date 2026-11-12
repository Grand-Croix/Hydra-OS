import { describe, expect, it } from 'vitest';
import { DeviceFirewallRulesQuerySchema } from '../schemas/devices-firewall';

describe('DeviceFirewallRulesQuerySchema format', () => {
  it('defaults to ufw, the dialect bridges are provisioned with', () => {
    expect(DeviceFirewallRulesQuerySchema.parse({})).toEqual({ format: 'ufw' });
  });

  it('rejects a dialect the serializer cannot render', () => {
    expect(DeviceFirewallRulesQuerySchema.safeParse({ format: 'nftables' }).success).toBe(false);
  });
});
