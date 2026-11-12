import { describe, expect, it } from 'vitest';
import { ZoneTelemetrySettingsSchema } from '../index';

describe('ZoneTelemetrySettingsSchema addendum', () => {
  it('leaves the size bound to the hub, whose byte count is the only one that matches the reported limit', () => {
    const settings = ZoneTelemetrySettingsSchema.partial().parse({ addendum: '#'.repeat(20_000) });

    expect(settings.addendum).toHaveLength(20_000);
  });
});

describe('ZoneTelemetrySettingsSchema request compatibility', () => {
  it('accepts a body from a client that predates the bridge and process knobs, saving them as defaults', () => {
    const settings = ZoneTelemetrySettingsSchema.parse({
      icmpIntervalSeconds: 30,
      chassisStatusIntervalSeconds: null,
      sensorsIntervalSeconds: null,
      healthIntervalSeconds: null,
      inventoryIntervalSeconds: null,
      pduSnmpIntervalSeconds: null,
      cduIntervalSeconds: null,
      scrapeTimeoutSeconds: null,
      snmpTimeoutSeconds: null,
      pingCount: null,
      addendum: null,
    });

    expect(settings).toMatchObject({ icmpIntervalSeconds: 30, stateTtlSeconds: null, probeTimeoutSeconds: null });
    expect(Object.keys(settings)).toHaveLength(Object.keys(ZoneTelemetrySettingsSchema.shape).length);
  });
});
