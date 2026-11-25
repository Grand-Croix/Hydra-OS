import {
  type PluginZoneControllerResults,
  type PluginZoneControllerSagas,
  PLUGIN_ZONE_CONTROLLER_RESULTS,
  PLUGIN_ZONE_CONTROLLER_SAGAS,
} from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { ZctrlModule } from '../../zctrl.module';
import { ZctrlQueueService } from '../../queue/zctrl-queue.service';
import { PluginZctrlResultRouter } from '../plugin-zctrl-result-router';
import { PluginZctrlSagasHostModule } from '../plugin-zctrl-sagas-host.module';

const enqueueSagaJobOrCoalesce = vi.fn().mockResolvedValue({ job: { id: 'job-1' }, coalesced: false });

@Module({
  providers: [{ provide: ZctrlQueueService, useValue: { enqueueSagaJobOrCoalesce } }],
  exports: [ZctrlQueueService],
})
class FakeZctrlModule {}

@Injectable()
class AlphaProbe {
  constructor(
    @Inject(PLUGIN_ZONE_CONTROLLER_SAGAS) readonly sagas: PluginZoneControllerSagas,
    @Inject(PLUGIN_ZONE_CONTROLLER_RESULTS) readonly results: PluginZoneControllerResults,
  ) {}
}

@Module({ providers: [AlphaProbe], imports: [PluginZctrlSagasHostModule.scopedFor('alpha')] })
class AlphaPluginModule {}

@Injectable()
class BetaProbe {
  constructor(
    @Inject(PLUGIN_ZONE_CONTROLLER_SAGAS) readonly sagas: PluginZoneControllerSagas,
    @Inject(PLUGIN_ZONE_CONTROLLER_RESULTS) readonly results: PluginZoneControllerResults,
  ) {}
}

@Module({ providers: [BetaProbe], imports: [PluginZctrlSagasHostModule.scopedFor('beta')] })
class BetaPluginModule {}

describe('PluginZctrlSagasHostModule.scopedFor', () => {
  it('gives each plugin its own namespace over one shared result router', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AlphaPluginModule, BetaPluginModule] })
      .overrideModule(ZctrlModule)
      .useModule(FakeZctrlModule)
      .compile();
    const alpha = moduleRef.get(AlphaProbe, { strict: false });
    const beta = moduleRef.get(BetaProbe, { strict: false });
    const router = moduleRef.get(PluginZctrlResultRouter, { strict: false });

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
