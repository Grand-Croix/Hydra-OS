// proves the gate allowlist is seeded from the granted gates of each enabled plugin, not from its manifest list.
import { definePlugin, GateRegistrationDeniedError } from '@hydrahost/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';
import { HostPluginGateBus } from '../host-plugin-gate-bus';
import { seedGateAllowlist } from '../plugin-host.module';

declare module '@hydrahost/plugin-sdk' {
  interface HydraOsGateMap {
    'test.gate': { value: number };
    'other.gate': { value: number };
  }
}

vi.mock('@hydrahost/plugins-config', () => ({
  default: [],
  pluginCapabilities: new Map(),
}));

const manifest = definePlugin({ id: 'gated', version: '0.0.0', allowedGates: ['test.gate', 'other.gate'] });

describe('seedGateAllowlist', () => {
  it('authorizes the granted gates, not the manifest list', () => {
    const bus = seedGateAllowlist(
      new HostPluginGateBus(),
      new Map([['gated', { gates: ['test.gate'] }]]),
      [{ enabled: true, plugin: manifest }],
    );
    const scoped = bus.scopedFor('gated');

    expect(() => scoped.register('test.gate', () => undefined)).not.toThrow();
    expect(() => scoped.register('other.gate', () => undefined)).toThrow(GateRegistrationDeniedError);
  });

  it('authorizes nothing for a plugin without an entry in the capabilities map', () => {
    const bus = seedGateAllowlist(new HostPluginGateBus(), new Map(), [{ enabled: true, plugin: manifest }]);

    expect(() => bus.scopedFor('gated').register('test.gate', () => undefined)).toThrow(GateRegistrationDeniedError);
  });

  it('skips a disabled plugin', () => {
    const bus = seedGateAllowlist(
      new HostPluginGateBus(),
      new Map([['gated', { gates: ['test.gate'] }]]),
      [{ enabled: false, plugin: manifest }],
    );

    expect(() => bus.scopedFor('gated').register('test.gate', () => undefined)).toThrow(GateRegistrationDeniedError);
  });
});
