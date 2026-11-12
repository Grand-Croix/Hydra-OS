// proves each zone setting the manager applies wins over its env fallback, and a null zone value keeps the env one.
import { zoneTelegrafConfigSchema, type HostConcurrencyLimits, type TierThresholds } from '@repo/monitoring-common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TargetRegistry } from '../../telegraf/target-registry';
import { buildDeviceSensorsService } from '../device-sensors.module';
import type { DeviceSensorsService } from '../device-sensors.service';

const captured = vi.hoisted(() => ({
  thresholds: (): unknown => null,
  limits: (): unknown => null,
  deps: { probeTimeoutSeconds: (): unknown => null, tierOf: (_deviceId: string): unknown => null },
  trackerTierOf: vi.fn(),
  trackerHas: vi.fn(),
}));

vi.mock('@repo/monitoring-common', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@repo/monitoring-common')>()),
  MonitoringTierTracker: class {
    constructor(thresholds: () => TierThresholds) {
      captured.thresholds = thresholds;
    }
    tierOf = captured.trackerTierOf;
    has = captured.trackerHas;
  },
  HostConcurrencyGovernor: class {
    constructor(limits: () => HostConcurrencyLimits) {
      captured.limits = limits;
    }
  },
}));

vi.mock('../device-sensors.service', () => ({
  DeviceSensorsService: class {
    constructor(_hints: unknown, _probe: unknown, _plan: unknown, deps: typeof captured.deps) {
      captured.deps = deps;
    }
  },
}));

const ENV = {
  TELEGRAF_TIER_DEGRADE_AFTER: '4',
  TELEGRAF_TIER_UNAUTHORIZED_AFTER: '5',
  TELEGRAF_TIER_SUSPEND_AFTER: '6',
  TELEGRAF_TIER_RECOVER_SUCCESSES: '7',
  MONITORING_HOST_REDFISH_CONCURRENCY: '2',
  MONITORING_HOST_IPMI_CONCURRENCY: '2',
  TELEGRAF_PROBE_TIMEOUT_SECONDS: '15',
  TELEGRAF_HALF_OPEN_COOLDOWN_SECONDS: '120',
};

const ZONE = zoneTelegrafConfigSchema.parse({
  intervalsSeconds: {
    icmp: null,
    chassis_status: null,
    sensors: null,
    health: null,
    inventory: null,
    pdu_snmp: null,
    cdu: null,
  },
  scrapeTimeoutSeconds: null,
  snmpTimeoutSeconds: null,
  pingCount: null,
  degradeAfter: 1,
  suspendAfter: null,
  redfishHostConcurrency: 8,
  ipmiHostConcurrency: null,
  probeTimeoutSeconds: 30,
  halfOpenCooldownSeconds: 600,
  addendum: null,
  pausedDeviceIds: [],
});

function build(zone: boolean): DeviceSensorsService {
  const registry = new TargetRegistry();
  if (zone) registry.setZoneConfig({ config: ZONE, addendum: null });
  return buildDeviceSensorsService(registry, ENV);
}

beforeEach(() => {
  captured.trackerTierOf.mockReset().mockReturnValue('full');
  captured.trackerHas.mockReset().mockReturnValue(true);
});

describe('buildDeviceSensorsService reported tier', () => {
  it('reports no tier for a device neither the bridge nor a probe has an outcome for, so the hub shows it as unknown', () => {
    captured.trackerHas.mockReturnValue(false);
    buildDeviceSensorsService(new TargetRegistry(), ENV);

    expect(captured.deps.tierOf('dev-1')).toBeNull();
  });

  it("reports the bridge's tier alone until a probe has an outcome for the device", () => {
    captured.trackerHas.mockReturnValue(false);
    const registry = new TargetRegistry();
    registry.upsert({ device_id: 'dev-1', monitoring_tier: 'unauthorized' });
    buildDeviceSensorsService(registry, ENV);

    expect(captured.deps.tierOf('dev-1')).toBe('unauthorized');
  });
});

describe('buildDeviceSensorsService zone overrides', () => {
  it('uses the env fallbacks while the bridge has forwarded no zone config', () => {
    build(false);
    captured.deps.tierOf('dev-1');

    expect(captured.thresholds()).toEqual({
      degradeAfter: 4,
      unauthorizedAfter: 5,
      suspendAfter: 6,
      recoverSuccesses: 7,
    });
    expect(captured.limits()).toEqual({ redfish: 2, ipmi: 2 });
    expect(captured.deps.probeTimeoutSeconds()).toBe(15);
    expect(captured.trackerTierOf).toHaveBeenCalledWith('dev-1', expect.any(Number), 120_000);
  });

  it('applies each zone value over its env fallback and keeps the env value where the zone left it null', () => {
    build(true);
    captured.deps.tierOf('dev-1');

    expect(captured.thresholds()).toEqual({
      degradeAfter: 1,
      unauthorizedAfter: 5,
      suspendAfter: 6,
      recoverSuccesses: 7,
    });
    expect(captured.limits()).toEqual({ redfish: 8, ipmi: 2 });
    expect(captured.deps.probeTimeoutSeconds()).toBe(30);
    expect(captured.trackerTierOf).toHaveBeenCalledWith('dev-1', expect.any(Number), 600_000);
  });
});
