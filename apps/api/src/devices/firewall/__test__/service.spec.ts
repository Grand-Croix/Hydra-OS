// Firewall rendering no longer depends on NetBird's account-range API: the overlay interface rule already
// admits NetBird-tunneled traffic, so rendering must succeed with no NetBird plugin involved at all.
import { Test } from '@nestjs/testing';
import { DeviceFirewallRulesResponseSchema } from '@repo/api-client';
import { ZoneNetworkType } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceContextBuilder } from '../../device-context/device-context.builder';
import { FirewallService } from '../service';

const DEVICE_ID = '550e8400-e29b-41d4-a716-446655440000';
const CONTEXT = {
  device: { id: DEVICE_ID, zone: { networkType: ZoneNetworkType.FLAT }, interfaces: [] },
  ipam: { prefixes: [], gateways: [], vlans: [], vrfs: [], l3RouteIps: [], vrfPrefixes: [] },
  tagAssignments: [],
  cabledInterfaceIds: [],
  prefixByIpId: {},
};

describe('FirewallService', () => {
  const build = vi.fn();
  let service: FirewallService;

  beforeEach(async () => {
    vi.clearAllMocks();
    build.mockResolvedValue(CONTEXT);
    const module = await Test.createTestingModule({
      providers: [
        FirewallService,
        { provide: DeviceContextBuilder, useValue: { build } },
        { provide: `LoggerService${FirewallService.name}`, useValue: { debug: vi.fn() } },
      ],
    }).compile();
    service = module.get(FirewallService);
  });

  it('renders from the zone-scoped context regardless of the NetBird account range', async () => {
    const result = await service.renderForDevice(DEVICE_ID, 'ufw');

    expect(build).toHaveBeenCalledWith(DEVICE_ID, { orgAgnosticPrefixes: true });
    expect(result).toMatchObject({ deviceId: DEVICE_ID, isVpc: false, format: 'ufw' });
    expect(DeviceFirewallRulesResponseSchema.parse(result)).toEqual(result);
    expect(result.blocks.map((b) => [b.id, b.vpcOnly])).toEqual([
      ['firewall-rules', false],
      ['firewall-defaults', false],
    ]);
  });
});
