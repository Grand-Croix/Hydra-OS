// proves that withPluginBackends gives each enabled plugin backend its contract collector and its scoped
// contracts module, so the hub attaches the plugin's implementations while it creates that module.
import { PLUGIN_CONTRACTS } from '@hydrahost/plugin-sdk';
import pluginsConfig from '@hydrahost/plugins-config';
import type { DynamicModule, Provider } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED = 'true';
  process.env.RADAR_SECRET_KEY = 'stub';
});

function dynamicModules(entries: DynamicModule['imports']): DynamicModule[] {
  return (entries ?? []).filter(
    (entry): entry is DynamicModule => typeof entry === 'object' && entry !== null && 'module' in entry,
  );
}

function provides(providers: Provider[] | undefined, token: unknown): boolean {
  return (providers ?? []).some(
    (provider) =>
      typeof provider === 'object' && provider !== null && 'provide' in provider && provider.provide === token,
  );
}

describe('AppModule plugin contract wiring', () => {
  const savedEnv = { ...process.env };

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    const urlKeys = ['DATABASE_URL', 'REDIS_URL', 'BASE_URL', 'S3_ENDPOINT_URL'];
    const plainKeys = [
      'HH_ENV',
      'BROKKR_HUB_PRIVATE_KEY',
      'S3_ACCESS_KEY_ID',
      'S3_BUCKET',
      'S3_SECRET_ACCESS_KEY',
      'BETTER_AUTH_SECRET',
      'DEVICE_TOKEN_PEPPER',
    ];
    for (const k of urlKeys) {
      process.env[k] ??= k === 'DATABASE_URL' ? 'postgresql://stub:stub@localhost:5432/stub' : 'http://localhost';
    }
    process.env.REDIS_URL = 'redis://localhost:6379';
    for (const k of plainKeys) process.env[k] ??= 'stub';
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  it('gives each enabled plugin backend its collector and its scoped contracts module', async () => {
    const { AppModule } = await import('../app.module');
    const pluginModules = dynamicModules((await AppModule.withPluginBackends()).imports);
    const pluginIds = pluginsConfig
      .filter((entry) => entry.enabled && entry.plugin.backendModule !== undefined)
      .map((entry) => entry.plugin.id);

    expect(pluginIds.length).toBeGreaterThan(0);
    for (const id of pluginIds) {
      const collector = Symbol.for(`@hydrahost/plugin-host/CONTRACT_COLLECTOR/${id}`);
      const pluginModule = pluginModules.find((candidate) => provides(candidate.providers, collector));
      const contractsModule = dynamicModules(pluginModule?.imports).find(
        (candidate) => candidate.module.name === `ScopedContractsModule(${id})`,
      );
      expect({
        id,
        collector: pluginModule !== undefined,
        contracts: provides(contractsModule?.providers, PLUGIN_CONTRACTS),
      }).toEqual({
        id,
        collector: true,
        contracts: true,
      });
    }
  }, 60_000);
});
