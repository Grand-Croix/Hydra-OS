import { TELEGRAF_INTERVAL_GROUPS } from '@repo/monitoring-common';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  type OwnedDevice,
  SERVER_GROUPS,
  renderOwnedDevicesConf,
  resetTelegrafRendererForTests,
} from '../telegraf-config-renderer.service';

const CONFIG = { bridge_api_url: 'http://bridge:8080', sensors_base_url: 'http://manager:18090' };
const SERVER: OwnedDevice = {
  device_id: 'dev-1',
  internal_name: 'dev-1',
  kind: 'server',
  bmc_ip: '10.0.0.1',
  icmp_addresses: { ipmi: '10.0.0.1' },
};

function render(device: OwnedDevice): string {
  return renderOwnedDevicesConf([device], CONFIG);
}

describe('renderOwnedDevicesConf is tier-independent for servers', () => {
  beforeEach(() => {
    resetTelegrafRendererForTests();
  });

  it('renders sensor scrapes for a healthy server', () => {
    const conf = render(SERVER);
    expect(conf).toContain('/api/monitoring/device/sensors');
    expect(conf).toContain('[[inputs.ping]]');
    expect(conf).toContain('urls = ["10.0.0.1"]');
  });

  it('renders byte-identical server output regardless of tier', () => {
    const full = render(SERVER);
    for (const tier of ['degraded', 'unauthorized', 'suspended'] as const) {
      expect(render({ ...SERVER, monitoring_tier: tier })).toBe(full);
    }
  });

  it('keeps the base cadence when degraded, with no render-side scaling', () => {
    expect(render(SERVER)).toContain('interval = "30s"');
    const conf = render({ ...SERVER, monitoring_tier: 'degraded' });
    expect(conf).toContain('/api/monitoring/device/sensors');
    expect(conf).toContain('interval = "30s"');
    expect(conf).not.toContain('interval = "90s"');
  });

  it('renders sensors when the bridge omits the tier', () => {
    expect(render(SERVER)).toContain('/api/monitoring/device/sensors');
  });
});

describe('renderOwnedDevicesConf toml escaping', () => {
  beforeEach(() => resetTelegrafRendererForTests());

  it('escapes quotes and backslashes in the hostname so the toml stays well-formed', () => {
    const conf = render({ ...SERVER, internal_name: 'a"b\\c' });
    expect(conf).toContain('hostname = "a\\"b\\\\c"');
    expect(conf).not.toContain('hostname = "a"b\\c"');
  });
});

describe('renderOwnedDevicesConf timeouts', () => {
  beforeEach(() => resetTelegrafRendererForTests());

  it('gives sensor scrapes a timeout long enough for an HGX probe fan-out', () => {
    const conf = render(SERVER);
    expect(conf).toContain('timeout = "90s"');
    expect(conf).not.toContain('timeout = "10s"');
  });

  it('keeps the short timeout for pdu snmp polls', () => {
    const conf = render({
      device_id: 'pdu-1',
      internal_name: 'pdu-1',
      kind: 'pdu',
      pdu_profile: 'apc',
      bmc_ip: '10.0.0.9',
    });
    expect(conf).toContain('timeout = "10s"');
    expect(conf).not.toContain('timeout = "90s"');
  });

  it('honours an explicit scrape timeout', () => {
    expect(renderOwnedDevicesConf([SERVER], { ...CONFIG, scrape_timeout: '45s' })).toContain('timeout = "45s"');
  });
});

describe('renderOwnedDevicesConf exporter metric names', () => {
  beforeEach(() => {
    resetTelegrafRendererForTests();
  });

  function processorBlocks(conf: string): string[] {
    const firstInput = conf.indexOf('[[inputs.');
    return conf
      .slice(0, firstInput)
      .split(/(?=\[\[processors\.)/)
      .filter((block) => block.startsWith('[[processors.'));
  }

  it('folds the value field into the measurement name so sensors ship as the exporter name', () => {
    const conf = renderOwnedDevicesConf(
      [SERVER, { device_id: 'pdu-1', internal_name: 'pdu-1', kind: 'pdu', pdu_profile: 'apc', bmc_ip: '10.0.0.9' }],
      CONFIG,
    );
    const rename = processorBlocks(conf).filter((block) => block.includes('metric.fields.pop("value")'));
    expect(rename).toHaveLength(1);
    expect(rename[0]).toContain('metric.name.split("_", 1)');
  });

  it('splits names only after every label processor has matched on the unsplit name', () => {
    const conf = renderOwnedDevicesConf(
      [SERVER, { device_id: 'pdu-1', internal_name: 'pdu-1', kind: 'pdu', pdu_profile: 'apc', bmc_ip: '10.0.0.9' }],
      CONFIG,
    );
    const blocks = processorBlocks(conf);
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks[blocks.length - 1]).toContain('metric.fields.pop("value")');
  });

  it('ships the bmc auth flag as bmc_auth_ok on every server and cdu scrape', () => {
    const conf = renderOwnedDevicesConf(
      [SERVER, { device_id: 'cdu-1', internal_name: 'cdu-1', kind: 'cdu', bmc_ip: '10.0.0.8' }],
      CONFIG,
    );
    const authBlocks = conf.split('[[inputs.http.json_v2]]').filter((b) => b.includes('measurement_name = "bmc_auth"'));
    expect(authBlocks.length).toBeGreaterThan(1);
    for (const block of authBlocks) expect(block).toContain('rename = "ok"');
  });

  it('scrapes a cdu twice: the 1m leak/pump tier at its own cdu interval, not the ping one, and the rest at the sensors interval', () => {
    const conf = renderOwnedDevicesConf(
      [{ device_id: 'cdu-1', internal_name: 'cdu-1', kind: 'cdu', bmc_ip: '10.0.0.8' }],
      {
        ...CONFIG,
        intervals: { icmp: '600s', cdu: '60s', sensors: '300s' },
      },
    );
    const inputs = conf.split('[[inputs.http]]').filter((b) => b.includes('"kind": "cdu"'));
    const fast = inputs.find((b) => b.includes('"group": "chassis_status"'));
    const slow = inputs.find((b) => b.includes('"group": "sensors"'));

    expect(inputs).toHaveLength(2);
    expect(fast).toContain('interval = "60s"');
    expect(fast).toContain('measurement_name = "cdu_leak_detector_ok"');
    expect(fast).not.toContain('measurement_name = "cdu_ambient_temp_celsius"');
    expect(slow).toContain('interval = "300s"');
    expect(slow).toContain('measurement_name = "cdu_ambient_temp_celsius"');
    expect(slow).not.toContain('measurement_name = "cdu_leak_detector_ok"');
  });

  it('renders cdu string items as info points so firmware and modes reach prometheus as <name>_info', () => {
    const conf = renderOwnedDevicesConf(
      [{ device_id: 'cdu-1', internal_name: 'cdu-1', kind: 'cdu', bmc_ip: '10.0.0.8' }],
      CONFIG,
    );
    const blocks = conf.split('[[inputs.http.json_v2]]');
    const block = (name: string): string | undefined => blocks.find((b) => b.includes(`measurement_name = "${name}"`));

    expect(block('cdu_firmware')).toContain('tags = ["value"]');
    expect(block('cdu_firmware')).toContain('included_keys = ["info"]');
    expect(block('cdu_pump_control_mode')).toContain('tags = ["pump", "value"]');
    expect(block('cdu_pump_state_ok')).toContain('included_keys = ["value"]');
  });

  it('ships redfish voltage and chassis power under the exporter label sets', () => {
    const blocks = render(SERVER).split('[[inputs.http.json_v2]]');
    const block = (name: string): string | undefined => blocks.find((b) => b.includes(`measurement_name = "${name}"`));
    expect(block('bmc_voltage_volts')).toContain('tags = ["sensor"]');
    expect(block('bmc_chassis_power_watts')).toBeDefined();
    expect(block('bmc_chassis_power_watts')).not.toContain('tags =');
    expect(block('sensor_voltage_volts')).toBeUndefined();
    expect(block('chassis_power_watts')).toBeUndefined();
  });

  it('tags ipmi sensor families with the exporter label keys', () => {
    const blocks = render(SERVER).split('[[inputs.http.json_v2]]');
    const block = (name: string): string | undefined => blocks.find((b) => b.includes(`measurement_name = "${name}"`));
    expect(block('bmc_temperature_celsius')).toContain('tags = ["component", "metric_type", "sensor"]');
    expect(block('bmc_system_temperature_celsius')).toContain('tags = ["component", "metric_type", "sensor", "zone"]');
    expect(block('bmc_fru')).toContain('included_keys = ["info"]');
    expect(block('bmc_inlet_temperature_celsius')).not.toContain('"component"');
  });
});

describe('interval group coverage', () => {
  it('gives every zone interval group a render arm, so a new group cannot be configured yet never scraped', () => {
    expect([...SERVER_GROUPS, 'icmp', 'pdu_snmp', 'cdu'].sort()).toEqual([...TELEGRAF_INTERVAL_GROUPS].sort());
  });
});

describe('renderOwnedDevicesConf device identity', () => {
  beforeEach(() => resetTelegrafRendererForTests());

  const identityOf = (conf: string): string[] => [...conf.matchAll(/hostname = "([^"]*)"/g)].map((m) => m[1] ?? '');

  it('keys every series on Device.internalName alone, with no device id or instance tag', () => {
    const conf = renderOwnedDevicesConf(
      [
        { ...SERVER, internal_name: 'h100-0042' },
        { device_id: 'pdu-1', kind: 'pdu', pdu_profile: 'apc', bmc_ip: '10.0.0.9', internal_name: 'PDU-R12-A' },
      ],
      CONFIG,
    );

    expect(new Set(identityOf(conf))).toEqual(new Set(['h100-0042', 'PDU-R12-A']));
    expect(conf).not.toMatch(/^\s*(device_id|instance) = /m);
  });

  it.each([
    ['unset', undefined],
    ['null', null],
    ['blank', '  '],
  ])('leaves out a device whose internalName is %s rather than label it by id', (_label, internalName) => {
    const conf = renderOwnedDevicesConf(
      [
        { ...SERVER, internal_name: 'h100-0042' },
        { device_id: 'pdu-1', kind: 'pdu', pdu_profile: 'apc', bmc_ip: '10.0.0.9', internal_name: internalName },
      ],
      CONFIG,
    );

    expect(identityOf(conf).every((name) => name === 'h100-0042')).toBe(true);
    expect(conf).not.toContain('10.0.0.9');
  });
});
