// Proves the gate bus attests which plugin deferred a gate, so the engine can record it on the job.
import { LifecycleGateDeferral, LifecycleGateRejection } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { AttributedGateDeferral, deferringPlugin, HostPluginGateBus } from '../host-plugin-gate-bus';

declare module '@hydrahost/plugin-sdk' {
  interface HydraOsGateMap {
    'attribution.gate': { value: number };
  }
}

function busWith(pluginId: string, outcome: Error): HostPluginGateBus {
  const bus = new HostPluginGateBus();
  bus.authorize(pluginId, ['attribution.gate']);
  bus.scopedFor(pluginId).register('attribution.gate', () => {
    throw outcome;
  });
  return bus;
}

describe('AttributedGateDeferral', () => {
  it('rethrows a plugin deferral with the id of the plugin that registered the handler', async () => {
    const bus = busWith('operator-hub', new LifecycleGateDeferral('Awaiting operator approval'));

    const error = await bus.runGate('attribution.gate', { value: 1 }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AttributedGateDeferral);
    expect(error).toBeInstanceOf(LifecycleGateDeferral);
    expect(error).toMatchObject({ reason: 'Awaiting operator approval', pluginId: 'operator-hub' });
  });

  it('names the scoped plugin even when the handler claims another id', async () => {
    const bus = busWith('operator-hub', new AttributedGateDeferral('Awaiting operator approval', 'commerce'));

    const error = await bus.runGate('attribution.gate', { value: 1 }).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ pluginId: 'operator-hub' });
  });

  it('passes a rejection through unchanged', async () => {
    const veto = new LifecycleGateRejection('payment method required');
    const bus = busWith('commerce', veto);

    await expect(bus.runGate('attribution.gate', { value: 1 })).rejects.toBe(veto);
  });

  it('reads the plugin id from an attributed deferral and null from any other deferral', () => {
    expect(deferringPlugin(new AttributedGateDeferral('Awaiting operator approval', 'operator-hub'))).toBe(
      'operator-hub',
    );
    expect(deferringPlugin(new LifecycleGateDeferral('waiting for the fabric'))).toBeNull();
  });
});
