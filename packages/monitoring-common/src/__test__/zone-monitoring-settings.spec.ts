import { describe, expect, it } from 'vitest';
import {
  checkZoneMonitoringSettings,
  EMPTY_ZONE_MONITORING_SETTINGS,
  settingsFromRows,
  settingsToRowChanges,
  telegrafAtomFrom,
  ZONE_MONITORING_KEYS,
} from '../zone-monitoring-settings';
import { zoneTelegrafConfigSchema } from '../zone-telegraf-config';

describe('zone monitoring rows', () => {
  // a setting stored in a row but left out of the atom would save fine and never reach a zone controller or the manager
  it('carries every numeric setting from its row into the atom the zone controllers read', () => {
    const numeric = Object.entries(ZONE_MONITORING_KEYS).filter(
      ([field]) => field !== 'addendum' && field !== 'disabledSources',
    );
    const atom = JSON.stringify(
      telegrafAtomFrom(settingsFromRows(numeric.map(([, key], i) => ({ key, value: 1000 + i }))), []),
    );

    numeric.forEach(([field], i) => {
      expect({ field, inAtom: atom.includes(`:${1000 + i}`) }).toEqual({ field, inAtom: true });
    });
  });

  it('round-trips settings through rows, with null meaning no row', () => {
    const settings = { ...EMPTY_ZONE_MONITORING_SETTINGS, healthIntervalSeconds: 900, addendum: '[[inputs.ping]]\n' };
    const { upserts, deletes } = settingsToRowChanges(settings);

    expect(upserts).toEqual([
      { key: 'telegraf.interval_seconds.health', value: 900 },
      { key: 'telegraf.addendum', value: '[[inputs.ping]]\n' },
    ]);
    expect(deletes).toHaveLength(Object.keys(ZONE_MONITORING_KEYS).length - 2);
    expect(settingsFromRows(upserts)).toEqual(settings);
  });

  it('publishes saved zone controller timings in the atom fields they parse, leaving unset ones null', () => {
    const settings = settingsFromRows([
      { key: 'telegraf.bridge.active_device_rescan_seconds', value: 900 },
      { key: 'telegraf.bridge.state_refresh_seconds', value: 240 },
    ]);
    const atom = zoneTelegrafConfigSchema.parse(telegrafAtomFrom(settings, []));

    expect(atom).toMatchObject({
      activeDeviceRescanSeconds: 900,
      unresolvedRetrySeconds: null,
      snmpProbeSeconds: null,
      stateRefreshSeconds: 240,
    });
  });

  it('publishes saved throttle and BMC load settings in the atom fields the zone controller and manager parse', () => {
    const settings = settingsFromRows([
      { key: 'telegraf.tier.suspend_after', value: 5 },
      { key: 'telegraf.manager.redfish_host_concurrency', value: 2 },
      { key: 'telegraf.manager.probe_timeout_seconds', value: 15 },
      { key: 'telegraf.bridge.target_refresh_seconds', value: 600 },
    ]);
    const atom = zoneTelegrafConfigSchema.parse(telegrafAtomFrom(settings, []));

    expect(atom).toMatchObject({
      suspendAfter: 5,
      degradeAfter: null,
      redfishHostConcurrency: 2,
      ipmiHostConcurrency: null,
      probeTimeoutSeconds: 15,
      targetRefreshSeconds: 600,
    });
  });

  it('publishes the disabled sources so the manager stops those protocols, and an empty list when none are saved', () => {
    const settings = settingsFromRows([{ key: 'telegraf.disabled_sources', value: ['ipmi', 'snmp'] }]);

    expect(zoneTelegrafConfigSchema.parse(telegrafAtomFrom(settings, [])).disabledSources).toEqual(['ipmi', 'snmp']);
    expect(telegrafAtomFrom(EMPTY_ZONE_MONITORING_SETTINGS, []).disabledSources).toEqual([]);
  });

  it('keeps the stored sources this version knows and ignores those from a newer hub, as the atom does', () => {
    expect(settingsFromRows([{ key: 'telegraf.disabled_sources', value: ['ipmi', 'wmi'] }]).disabledSources).toEqual([
      'ipmi',
    ]);
    expect(settingsFromRows([{ key: 'telegraf.disabled_sources', value: ['wmi'] }])).toEqual(
      EMPTY_ZONE_MONITORING_SETTINGS,
    );
  });

  it('writes a disabled source list as one row and deletes it once every source is back on', () => {
    const off = settingsToRowChanges({ ...EMPTY_ZONE_MONITORING_SETTINGS, disabledSources: ['ipmi', 'snmp'] });
    const on = settingsToRowChanges(EMPTY_ZONE_MONITORING_SETTINGS);

    expect(off.upserts).toContainEqual({ key: 'telegraf.disabled_sources', value: ['ipmi', 'snmp'] });
    expect(settingsFromRows(off.upserts).disabledSources).toEqual(['ipmi', 'snmp']);
    expect(on.deletes).toContain('telegraf.disabled_sources');
  });

  it('parses an atom naming a source this manager does not know, so a newer hub cannot break the whole config', () => {
    const atom = { ...telegrafAtomFrom(EMPTY_ZONE_MONITORING_SETTINGS, []), disabledSources: ['snmp', 'wmi'] };

    expect(zoneTelegrafConfigSchema.parse(atom).disabledSources).toEqual(['snmp', 'wmi']);
  });

  it('ignores keys it does not know so a newer hub row cannot break an older reader', () => {
    expect(settingsFromRows([{ key: 'telegraf.future_knob', value: 1 }])).toEqual(EMPTY_ZONE_MONITORING_SETTINGS);
  });

  it('falls back to the default for a value of the wrong shape rather than publishing it', () => {
    expect(
      settingsFromRows([
        { key: 'telegraf.ping_count', value: '3' },
        { key: 'telegraf.interval_seconds.icmp', value: 1.5 },
        { key: 'telegraf.addendum', value: 42 },
      ]),
    ).toEqual(EMPTY_ZONE_MONITORING_SETTINGS);
  });
});

describe('checkZoneMonitoringSettings', () => {
  it('saves an empty source list as no row and dedupes a repeated source, so the stored list stays canonical', () => {
    const empty = checkZoneMonitoringSettings({ ...EMPTY_ZONE_MONITORING_SETTINGS, disabledSources: [] });
    const repeated = checkZoneMonitoringSettings({
      ...EMPTY_ZONE_MONITORING_SETTINGS,
      disabledSources: ['snmp', 'ipmi', 'snmp'],
    });

    expect(empty.settings.disabledSources).toBeNull();
    expect(repeated.settings.disabledSources).toEqual(['ipmi', 'snmp']);
  });

  it('saves a whitespace-only addendum as no addendum, so it deletes the row instead of storing blanks', () => {
    const { settings, problems } = checkZoneMonitoringSettings({ ...EMPTY_ZONE_MONITORING_SETTINGS, addendum: '  \n' });
    expect(settings.addendum).toBeNull();
    expect(problems).toEqual([]);
  });

  it('reports every cross-field rule a save breaks, so the hub and admin reject the same inputs', () => {
    const { problems } = checkZoneMonitoringSettings({
      ...EMPTY_ZONE_MONITORING_SETTINGS,
      stateRefreshSeconds: 900,
      probeTimeoutSeconds: 90,
    });
    expect(problems).toEqual([
      'probeTimeoutSeconds (90) must be below scrapeTimeoutSeconds (90)',
      'stateRefreshSeconds (900) must be below stateTtlSeconds (900)',
    ]);
  });
});
