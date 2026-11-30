// Proves HydraConnectModule resolves with only the host tokens a plugin without dataAccess gets: a provider that injects
// PLUGIN_PRISMA_CLIENT fails to compile here, as it would fail at runtime on the hub's denied proxy.
import {
  PLUGIN_AUDIT,
  PLUGIN_DEVICE_FACTS,
  PLUGIN_ENABLED_IDS,
  PLUGIN_EVENT_BUS,
  PLUGIN_PRISMA_CLIENT,
  PLUGIN_REDIS_CLIENT,
  PLUGIN_REQUEST_CONTEXT,
  PLUGIN_SCHEMA_DB,
} from '@hydrahost/plugin-sdk';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import pluginManifest from '../../plugin';
import { HYDRA_CONNECT_CONFIG } from '../config.token';
import { HydraConnectModule } from '../hydra-connect.module';

const HOST_TOKENS = [
  PLUGIN_AUDIT,
  PLUGIN_DEVICE_FACTS,
  PLUGIN_ENABLED_IDS,
  PLUGIN_EVENT_BUS,
  PLUGIN_REDIS_CLIENT,
  PLUGIN_REQUEST_CONTEXT,
  PLUGIN_SCHEMA_DB,
  HYDRA_CONNECT_CONFIG,
];

@Global()
@Module({
  providers: HOST_TOKENS.map((token) => ({ provide: token, useValue: {} })),
  exports: HOST_TOKENS,
})
class HostTokensModule {}

describe('HydraConnectModule', () => {
  it('declares no dataAccess, so the hub grants it no full client', () => {
    expect(pluginManifest.dataAccess).toBeUndefined();
  });

  it('resolves every provider without PLUGIN_PRISMA_CLIENT', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [HostTokensModule, HydraConnectModule] }).compile();

    expect(() => moduleRef.get(PLUGIN_PRISMA_CLIENT, { strict: false })).toThrow();
    await moduleRef.close();
  });
});
