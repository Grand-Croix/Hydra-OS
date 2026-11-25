// proves that withPluginBackends gives each enabled plugin backend its contract collector and scoped contracts
// module, and that the route list of each plugin holds no host controller and stays the same on each run and reset.
import { PLUGIN_CONTRACTS } from '@hydrahost/plugin-sdk';
import pluginsConfig from '@hydrahost/plugins-config';
import type { DynamicModule, Provider } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { collectModuleControllers, controllerHandlers } from '../common/controller-route-paths';
import { API_DOCS_ROUTES } from '../common/docs-paths';
import type { PathAlias } from '../plugin-host/path-alias-table';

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

async function pluginRouteLinesAfterModuleReset(): Promise<Map<string, string[]>> {
  vi.resetModules();
  const { Logger } = await import('@nestjs/common');
  const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  const { AppModule } = await import('../app.module');
  await AppModule.withPluginBackends();
  const byPlugin = new Map<string, string[]>();
  for (const [message] of log.mock.calls) {
    if (typeof message !== 'string' || !message.startsWith('plugin route ')) continue;
    const pluginId = message.split(' ')[2];
    byPlugin.set(pluginId, [...(byPlugin.get(pluginId) ?? []), message]);
  }
  log.mockRestore();
  return byPlugin;
}

const operatorHubEnabled = pluginsConfig.some((entry) => entry.enabled && entry.plugin.id === 'operator-hub');

describe('AppModule plugin contract wiring', () => {
  const savedEnv = { ...process.env };

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    const urlKeys = ['DATABASE_URL', 'REDIS_URL', 'BASE_URL', 'S3_ENDPOINT_URL'];
    const plainKeys = [
      'HH_ENV',
      'HYDRAOS_HUB_PRIVATE_KEY',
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

  it.skipIf(!operatorHubEnabled)('loads no host controller into the plugin route table, also on a second run', async () => {
    const { AppModule } = await import('../app.module');
    const { hubPluginRouteTable } = await import('../plugin-host/plugin-route-table');
    const hostHandlers = new Map(
      (await collectModuleControllers(AppModule)).flatMap((controller) =>
        controllerHandlers(controller).map(({ ref, name }): [object, string] => [ref, `${controller.name}.${name}`]),
      ),
    );
    const load = vi.spyOn(hubPluginRouteTable, 'load');

    for (let run = 0; run < 2; run += 1) {
      await AppModule.withPluginBackends();
      const routes = load.mock.lastCall?.[0] ?? [];

      expect(routes.length).toBeGreaterThan(0);
      expect(routes.flatMap((route) => hostHandlers.get(route.ref) ?? [])).toEqual([]);
    }
  }, 60_000);

  it.skipIf(!operatorHubEnabled)('lists the same routes for each plugin on three runs, each after a module reset', async () => {
    const runs: Map<string, string[]>[] = [];
    for (let run = 0; run < 3; run += 1) runs.push(await pluginRouteLinesAfterModuleReset());

    expect(runs[0].get('operator-hub')?.length ?? 0).toBeGreaterThan(0);
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
  }, 120_000);

  it('checks the path aliases of each enabled plugin against the plugin, core, hub controller and API docs routes, and loads the result', async () => {
    vi.resetModules();
    const { Logger } = await import('@nestjs/common');
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const actual = await import('../plugin-host/path-alias-table');
    const alias: PathAlias = {
      pluginId: 'acme',
      domain: 'servers',
      method: 'GET',
      from: '/api/v1/admin/servers/:id/jobs',
      to: '/api/v1/plugins/acme/servers/:id/jobs',
      deprecatedAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2999-01-01T00:00:00Z'),
    };
    const buildPathAliases = vi.fn<typeof actual.buildPathAliases>(() => [alias]);
    vi.doMock('../plugin-host/path-alias-table', () => ({ ...actual, buildPathAliases }));
    const { AppModule } = await import('../app.module');

    await AppModule.withPluginBackends();
    vi.doUnmock('../plugin-host/path-alias-table');
    const lines = log.mock.calls.map(([message]) => String(message));
    log.mockRestore();

    const enabled = pluginsConfig.filter((entry) => entry.enabled);
    const [sources, served] = buildPathAliases.mock.calls[0];
    expect(sources).toEqual(enabled.map(({ plugin }) => ({ pluginId: plugin.id, declared: plugin.pathAliases })));
    expect(served).toContainEqual({ method: 'GET', path: '/api/v1/admin/interruptible-evictions' });
    const hubRoutes = (await collectModuleControllers(AppModule)).flatMap((controller) =>
      controllerHandlers(controller).flatMap(({ method, paths }) => paths.map((path) => ({ method, path }))),
    );
    const outsideContract = { method: 'ALL', path: '/api/v1/auth/*path' };
    expect(actual.contractRoutes(contract)).not.toContainEqual(outsideContract);
    expect(hubRoutes).toContainEqual(outsideContract);
    expect(served).toEqual(expect.arrayContaining(hubRoutes));
    expect(served).toEqual(expect.arrayContaining([...API_DOCS_ROUTES]));
    expect(served.filter((route) => route.pluginId !== undefined)).toHaveLength(
      lines.filter((line) => line.startsWith('plugin route ')).length,
    );
    expect(lines.filter((line) => line.startsWith('path alias acme GET /api/v1/admin/servers/:id/jobs '))).toHaveLength(1);
    expect(actual.hubPathAliasTable.match('GET', '/api/v1/admin/servers/42/jobs')?.target).toBe(
      '/api/v1/plugins/acme/servers/42/jobs',
    );
  }, 60_000);
});
