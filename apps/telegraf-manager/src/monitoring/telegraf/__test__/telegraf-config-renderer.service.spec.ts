import { beforeEach, describe, expect, it } from 'vitest';

import {
  type OwnedDevice,
  renderOwnedDevicesConf,
  resetTelegrafRendererForTests,
} from '../telegraf-config-renderer.service';

const CONFIG = { bridge_api_url: 'http://bridge:8080', sensors_base_url: 'http://manager:18090' };
const SERVER: OwnedDevice = {
  device_id: 'dev-1',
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

  it('escapes quotes and backslashes in device_id so the toml stays well-formed', () => {
    const conf = render({ ...SERVER, device_id: 'a"b\\c' });
    expect(conf).toContain('device_id = "a\\"b\\\\c"');
    expect(conf).not.toContain('device_id = "a"b\\c"');
  });
});
