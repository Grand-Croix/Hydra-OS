// proves the zone controller env vars set its discovery-timing fallback, used when the zone leaves one
// unset.
import { describe, expect, it } from 'vitest';

import { buildTelegrafManagerPublisherConfig } from '../monitoring.config';

describe('buildTelegrafManagerPublisherConfig timing', () => {
  it('rescans for devices every 30 minutes by default, since each scan walks the whole shared keyspace', () => {
    expect(buildTelegrafManagerPublisherConfig({})).toMatchObject({
      timing: {
        activeDeviceRescanMs: 1_800_000,
        unresolvedRetryMs: 60_000,
        snmpProbeMs: 60_000,
        stateRefreshMs: 300_000,
        stateTtlMs: 900_000,
        halfOpenCooldownMs: 300_000,
        targetRefreshMs: 3_600_000,
      },
      tierThresholds: { degradeAfter: 2, unauthorizedAfter: 3, suspendAfter: 3, recoverSuccesses: 3 },
    });
  });

  it('takes each timing from its env var in seconds', () => {
    const { timing, tierThresholds } = buildTelegrafManagerPublisherConfig({
      TELEGRAF_ACTIVE_DEVICE_RESCAN_SECONDS: '600',
      TELEGRAF_UNRESOLVED_RETRY_SECONDS: '30',
      TELEGRAF_SNMP_PROBE_SECONDS: '120',
      TELEGRAF_STATE_REFRESH_SECONDS: '240',
      TELEGRAF_STATE_TTL_SECONDS: '480',
      TELEGRAF_HALF_OPEN_COOLDOWN_SECONDS: '90',
      TELEGRAF_TARGET_REFRESH_SECONDS: '900',
      TELEGRAF_TIER_DEGRADE_AFTER: '4',
      TELEGRAF_TIER_UNAUTHORIZED_AFTER: '5',
      TELEGRAF_TIER_SUSPEND_AFTER: '6',
      TELEGRAF_TIER_RECOVER_SUCCESSES: '7',
    });
    expect(timing).toEqual({
      activeDeviceRescanMs: 600_000,
      unresolvedRetryMs: 30_000,
      snmpProbeMs: 120_000,
      stateRefreshMs: 240_000,
      stateTtlMs: 480_000,
      halfOpenCooldownMs: 90_000,
      targetRefreshMs: 900_000,
    });
    expect(tierThresholds).toEqual({ degradeAfter: 4, unauthorizedAfter: 5, suspendAfter: 6, recoverSuccesses: 7 });
  });

  it('refuses a state refresh at or above the state TTL, which would let quiet devices flap to no data', () => {
    expect(() =>
      buildTelegrafManagerPublisherConfig({ TELEGRAF_STATE_REFRESH_SECONDS: '600', TELEGRAF_STATE_TTL_SECONDS: '600' }),
    ).toThrow(/must be below TELEGRAF_STATE_TTL_SECONDS/);
  });

  it('refuses a zero or negative timing or threshold, which would rescan or suspend on every tick', () => {
    expect(() => buildTelegrafManagerPublisherConfig({ TELEGRAF_ACTIVE_DEVICE_RESCAN_SECONDS: '0' })).toThrow(
      /TELEGRAF_ACTIVE_DEVICE_RESCAN_SECONDS must be a positive integer/,
    );
    expect(() => buildTelegrafManagerPublisherConfig({ TELEGRAF_TIER_SUSPEND_AFTER: '-1' })).toThrow(
      /TELEGRAF_TIER_SUSPEND_AFTER/,
    );
  });

  it('refuses a non-integer value instead of silently using the default', () => {
    expect(() => buildTelegrafManagerPublisherConfig({ TELEGRAF_SNMP_PROBE_SECONDS: '1m' })).toThrow(
      /TELEGRAF_SNMP_PROBE_SECONDS/,
    );
  });
});
