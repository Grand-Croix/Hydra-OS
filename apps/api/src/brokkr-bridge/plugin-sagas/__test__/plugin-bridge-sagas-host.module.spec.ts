import {
  PLUGIN_BRIDGE_RESULTS,
  PLUGIN_BRIDGE_SAGAS,
  type PluginBridgeResults,
  type PluginBridgeSagas,
} from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { BrokkrBridgeModule } from '../../brokkr-bridge.module';
import { BridgeQueueService } from '../../queue/bridge-queue.service';
import { PluginBridgeResultRouter } from '../plugin-bridge-result-router';
import { PluginBridgeSagasHostModule } from '../plugin-bridge-sagas-host.module';

const enqueueSagaJobOrCoalesce = vi.fn().mockResolvedValue({ job: { id: 'job-1' }, coalesced: false });

@Module({
  providers: [{ provide: BridgeQueueService, useValue: { enqueueSagaJobOrCoalesce } }],
  exports: [BridgeQueueService],
})
class FakeBrokkrBridgeModule {}

@Injectable()
class AlphaProbe {
  constructor(
    @Inject(PLUGIN_BRIDGE_SAGAS) readonly sagas: PluginBridgeSagas,
    @Inject(PLUGIN_BRIDGE_RESULTS) readonly results: PluginBridgeResults,
  ) {}
}

@Module({ providers: [AlphaProbe], imports: [PluginBridgeSagasHostModule.scopedFor('alpha')] })
class AlphaPluginModule {}

@Injectable()
class BetaProbe {
  constructor(
    @Inject(PLUGIN_BRIDGE_SAGAS) readonly sagas: PluginBridgeSagas,
    @Inject(PLUGIN_BRIDGE_RESULTS) readonly results: PluginBridgeResults,
  ) {}
}

@Module({ providers: [BetaProbe], imports: [PluginBridgeSagasHostModule.scopedFor('beta')] })
class BetaPluginModule {}

describe('PluginBridgeSagasHostModule.scopedFor', () => {
  it('gives each plugin its own namespace over one shared result router', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AlphaPluginModule, BetaPluginModule] })
      .overrideModule(BrokkrBridgeModule)
      .useModule(FakeBrokkrBridgeModule)
      .compile();
    const alpha = moduleRef.get(AlphaProbe, { strict: false });
    const beta = moduleRef.get(BetaProbe, { strict: false });
    const router = moduleRef.get(PluginBridgeResultRouter, { strict: false });

    await alpha.sagas.enqueue({ zoneId: 'zone-1', saga: 'audit', payload: {} });
    await beta.sagas.enqueue({ zoneId: 'zone-1', saga: 'audit', payload: {} });
    const alphaHandler = vi.fn();
    const betaHandler = vi.fn();
    alpha.results.onResult('audit', alphaHandler);
    beta.results.onResult('audit', betaHandler);

    expect(enqueueSagaJobOrCoalesce.mock.calls.map((call) => call[1])).toEqual([
      'plugin:alpha:audit',
      'plugin:beta:audit',
    ]);
    expect(router.handlerFor('plugin:alpha:audit')).toBe(alphaHandler);
    expect(router.handlerFor('plugin:beta:audit')).toBe(betaHandler);
    await moduleRef.close();
  });
});
