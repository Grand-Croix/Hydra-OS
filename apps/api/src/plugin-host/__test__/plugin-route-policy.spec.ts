// proves the route id and audience of each plugin handler, rules R1 to R7, the warning for a plugin with
// no policy, the lookup table, and that a host module shared into a nested plugin module adds no route.
import { PLUGIN_SCHEMA_DB, type PluginPermissionDefinition, type PluginRoutePolicy } from '@hydrahost/plugin-sdk';
import { PublicRoute } from '@hydrahost/plugin-sdk/nest';
import { All, Controller, Get, Inject, Injectable, Module, type DynamicModule, type Type } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { API_PREFIX } from '@repo/api-client';
import { initContract } from '@ts-rest/core';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { ClassRef } from '../../common/controller-route-paths';
import {
  assertPluginRoutePolicies,
  buildPluginRoutes,
  PluginRoutePolicyError,
  type PluginRouteProblem,
  type PluginRouteSource,
} from '../plugin-route-policy';
import { NO_PLUGIN_ROUTES, PluginRouteTable } from '../plugin-route-table';
import { shareScopedModules } from '../scoped-module-imports';

const c = initContract();
const contract = c.router(
  {
    listThings: { method: 'GET', path: '/plugins/acme/things', responses: { 200: z.object({}) } },
    getThing: { method: 'GET', path: '/plugins/acme/things/:id', responses: { 200: z.object({}) } },
    saveThing: { method: 'POST', path: '/plugins/acme/things', body: z.object({}), responses: { 201: z.object({}) } },
  },
  { pathPrefix: API_PREFIX },
);

@Controller()
class ThingsController {
  @PublicRoute()
  @TsRestHandler(contract.listThings)
  list() {
    return tsRestHandler(contract.listThings, async () => ({ status: 200 as const, body: {} }));
  }

  @TsRestHandler(contract.getThing)
  get() {
    return tsRestHandler(contract.getThing, async () => ({ status: 200 as const, body: {} }));
  }
}

@PublicRoute()
@Controller()
class OpenController {
  @TsRestHandler(contract.saveThing)
  save() {
    return tsRestHandler(contract.saveThing, async () => ({ status: 201 as const, body: {} }));
  }
}

@Controller(`${API_PREFIX.slice(1)}/acme-raw`)
class RawController {
  @All(['feed', 'feed/{*path}'])
  feed() {
    return {};
  }
}

@Controller()
class MultiController {
  @TsRestHandler(contract)
  handle() {
    return tsRestHandler(contract, {
      listThings: async () => ({ status: 200 as const, body: {} }),
      getThing: async () => ({ status: 200 as const, body: {} }),
      saveThing: async () => ({ status: 201 as const, body: {} }),
    });
  }
}

@Controller(`${API_PREFIX.slice(1)}/host`)
class HostController {
  @PublicRoute()
  @Get('status')
  status() {
    return {};
  }
}

@Module({ controllers: [HostController] })
class HostRoutesModule {}

@Injectable()
class SchemaDbConsumer {
  constructor(@Inject(PLUGIN_SCHEMA_DB) readonly db: unknown) {}
}

function scopedHostModule(): DynamicModule {
  return {
    module: class ScopedHostModule {},
    imports: [HostRoutesModule],
    providers: [{ provide: PLUGIN_SCHEMA_DB, useValue: {} }],
    exports: [PLUGIN_SCHEMA_DB],
  };
}

function pluginWithNestedScopedConsumer(): { root: Type<unknown>; nested: Type<unknown> } {
  @Module({ providers: [SchemaDbConsumer] })
  class NestedPluginModule {}
  @Module({ imports: [NestedPluginModule], controllers: [ThingsController] })
  class PluginRootModule {}
  return { root: PluginRootModule, nested: NestedPluginModule };
}

function pluginWithPromiseImport(): ClassRef {
  @Module({ imports: [Promise.resolve({ module: class PromisedModule {}, controllers: [ThingsController] })] })
  class PluginRootModule {}
  return PluginRootModule;
}

function moduleOf(...controllers: Type<unknown>[]): ClassRef {
  @Module({ controllers })
  class FixtureModule {}
  return FixtureModule;
}

function source(
  moduleClass: ClassRef,
  routePolicy?: PluginRoutePolicy,
  publicRoutes = routePolicy?.public ?? [],
): PluginRouteSource {
  return { pluginId: 'acme', manifest: { routePolicy, contract }, moduleClass, publicRoutes };
}

function policyFromJson(json: string): PluginRoutePolicy {
  const policy: PluginRoutePolicy = JSON.parse(json);
  return policy;
}

function withPermissions(base: PluginRouteSource, permissions: readonly PluginPermissionDefinition[]): PluginRouteSource {
  return { ...base, manifest: { ...base.manifest, permissions } };
}

const OPERATOR_AND_TENANT_KEYS: PluginPermissionDefinition[] = [
  { resource: 'acme', action: 'manage', description: 'x', audit: 'mutating', scope: 'operator' },
  { resource: 'acme', action: 'read', description: 'x', audit: 'read-only' },
];

const R7_ACME_MANAGE =
  'Plugin "acme" declares the operator-scope permission acme:manage and no routePolicy. Fix: add routePolicy to ' +
  'the manifest of the plugin.';

function r5Of(audience: string): PluginRouteProblem {
  return {
    level: 'fail',
    code: 'R5',
    message:
      `Plugin "acme" routePolicy uses the audience "${audience}". The audiences are tenant, operator and staff. ` +
      'A route is public only through routePolicy.public and a route:public grant.',
  };
}

function codesOf(problems: readonly PluginRouteProblem[], code: string) {
  return problems.filter((problem) => problem.code === code);
}

const R1_LIST_THINGS =
  'Plugin "acme" route GET /api/v1/plugins/acme/things (ThingsController.list) is marked public, and ' +
  'routePolicy.public does not list "listThings". Fix: add "listThings" to routePolicy.public and grant ' +
  'route:public:listThings, or remove @PublicRoute().';

const W1_THINGS_AND_RAW =
  'Plugin "acme" declares no routePolicy: 4 routes have no audience, 1 are public by decorator, 2 are outside ' +
  '/api/v1/plugins/acme.';

describe('buildPluginRoutes', () => {
  it('names a contract handler by its key and keeps a :id path', async () => {
    const report = await buildPluginRoutes([source(moduleOf(ThingsController), { default: 'tenant', public: ['listThings'] })]);

    expect(report.routes).toMatchObject([
      { id: 'listThings', method: 'GET', path: '/api/v1/plugins/acme/things', audience: 'public' },
      { id: 'getThing', path: '/api/v1/plugins/acme/things/:id', audience: 'tenant' },
    ]);
    expect(report.problems).toEqual([]);
  });

  it('keeps a declared entry with no grant on the default', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(ThingsController), { default: 'tenant', public: ['listThings'] }, []),
    ]);

    expect(report.routes.find((route) => route.id === 'listThings')?.audience).toBe('tenant');
  });

  it('R1: fails a route that is marked public outside the list', async () => {
    const report = await buildPluginRoutes([source(moduleOf(ThingsController), { default: 'tenant' })]);

    expect(report.problems).toEqual([{ level: 'fail', code: 'R1', message: R1_LIST_THINGS }]);
  });

  it('R1: counts a class-level mark for each handler', async () => {
    const report = await buildPluginRoutes([source(moduleOf(OpenController), { default: 'tenant' })]);

    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]).toMatchObject({ level: 'fail', code: 'R1' });
    expect(report.problems[0].message).toContain('routePolicy.public does not list "saveThing"');
  });

  it('lists the routes of a controller behind a promise import', async () => {
    const report = await buildPluginRoutes([
      source(pluginWithPromiseImport(), { default: 'tenant', public: ['listThings'] }),
    ]);

    expect(report.routes.map((route) => `${route.controller}.${route.handler}`)).toEqual([
      'ThingsController.list',
      'ThingsController.get',
    ]);
    expect(report.problems).toEqual([]);
  });

  it('R1: fails a public mark behind a promise import that the list does not name', async () => {
    const report = await buildPluginRoutes([source(pluginWithPromiseImport(), { default: 'tenant' })]);

    expect(report.problems).toEqual([{ level: 'fail', code: 'R1', message: R1_LIST_THINGS }]);
  });

  it('R2: fails a path outside the plugin prefix', async () => {
    const report = await buildPluginRoutes([source(moduleOf(RawController), { default: 'tenant' })]);

    expect(codesOf(report.problems, 'R2')).toHaveLength(2);
    expect(report.problems).toHaveLength(2);
    expect(report.problems[0].message).toBe(
      'Plugin "acme" route ALL /api/v1/acme-raw/feed (RawController.feed) is outside /api/v1/plugins/acme. ' +
        'Fix: move the route under the plugin prefix.',
    );
    expect(report.routes.map((route) => route.id)).toEqual([
      'ALL:/api/v1/acme-raw/feed',
      'ALL:/api/v1/acme-raw/feed/{*path}',
    ]);
  });

  it('R3: fails an entry that names no route', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(ThingsController), {
        default: 'tenant',
        public: ['listThings', 'gone'],
        overrides: { alsoGone: 'tenant' },
      }),
    ]);

    const r3 = codesOf(report.problems, 'R3');
    expect(r3).toHaveLength(2);
    expect(r3[0].message).toBe(
      'Plugin "acme" routePolicy.public names "gone", and no route of the plugin has that id. ' +
        'Route ids: listThings, getThing.',
    );
    expect(r3[1].message).toContain('routePolicy.overrides names "alsoGone"');
  });

  it('R4: fails an id in public and in overrides', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(ThingsController), {
        default: 'tenant',
        public: ['listThings'],
        overrides: { listThings: 'tenant' },
      }),
    ]);

    expect(report.problems).toEqual([
      {
        level: 'fail',
        code: 'R4',
        message: 'Plugin "acme" routePolicy names "listThings" in public and in overrides. A route has one audience.',
      },
    ]);
  });

  it('accepts an operator default and a staff override', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(MultiController), { default: 'operator', overrides: { getThing: 'staff' } }),
    ]);

    expect(report.routes.map((route) => [route.id, route.audience])).toEqual([
      ['listThings', 'operator'],
      ['getThing', 'staff'],
      ['saveThing', 'operator'],
    ]);
    expect(report.problems).toEqual([]);
  });

  it.each(['public', 'admin', 'constructor'])(
    'R5: fails a default audience outside tenant, operator and staff: %s',
    async (audience) => {
      const report = await buildPluginRoutes([
        source(moduleOf(MultiController), policyFromJson(JSON.stringify({ default: audience }))),
      ]);

      expect(report.problems).toEqual([r5Of(audience)]);
    },
  );

  it('R5: fails an override with the value public', async () => {
    const report = await buildPluginRoutes([
      source(
        moduleOf(ThingsController),
        policyFromJson('{"default":"tenant","public":["listThings"],"overrides":{"getThing":"public"}}'),
      ),
    ]);

    expect(report.problems).toEqual([r5Of('public')]);
  });

  it('R5: fails once when the default and an override share one audience outside the list', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(MultiController), policyFromJson('{"default":"public","overrides":{"listThings":"public"}}')),
    ]);

    expect(report.problems).toEqual([r5Of('public')]);
  });

  it('R6: fails a handler whose paths get more than one audience', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(RawController), { default: 'tenant', public: ['ALL:/api/v1/acme-raw/feed'] }),
    ]);

    expect(codesOf(report.problems, 'R2')).toHaveLength(2);
    expect(codesOf(report.problems, 'R6')).toEqual([
      {
        level: 'fail',
        code: 'R6',
        message:
          'Plugin "acme" handler RawController.feed serves /api/v1/acme-raw/feed, /api/v1/acme-raw/feed/{*path} ' +
          'with more than one audience. Fix: give each path the same audience.',
      },
    ]);
  });

  it('R6: fails a handler whose declared audiences differ, also with no grant', async () => {
    const report = await buildPluginRoutes([
      source(moduleOf(RawController), { default: 'tenant', public: ['ALL:/api/v1/acme-raw/feed'] }, []),
    ]);

    expect(report.routes.map((route) => route.audience)).toEqual(['tenant', 'tenant']);
    expect(codesOf(report.problems, 'R6')).toHaveLength(1);
  });

  it('gives each route of a multi-route handler its own id', async () => {
    const report = await buildPluginRoutes([source(moduleOf(MultiController), { default: 'tenant', public: ['saveThing'] })]);

    expect(report.routes.map((route) => route.id)).toEqual(['listThings', 'getThing', 'saveThing']);
    expect(report.routes.filter((route) => route.audience === 'public').map((route) => route.id)).toEqual([
      'saveThing',
    ]);
    expect(report.problems).toEqual([]);
  });

  it('W1: warns once for a plugin with no policy', async () => {
    const report = await buildPluginRoutes([source(moduleOf(ThingsController, RawController))]);

    expect(report.routes.map((route) => route.audience)).toEqual(['undeclared', 'undeclared', 'undeclared', 'undeclared']);
    expect(report.problems).toEqual([{ level: 'warn', code: 'W1', message: W1_THINGS_AND_RAW }]);
  });

  it('gives no problem for a plugin with no route', async () => {
    expect(await buildPluginRoutes([source(moduleOf())])).toEqual({ routes: [], problems: [] });
  });

  it('R7: fails an operator-scope key with no policy', async () => {
    const report = await buildPluginRoutes([
      withPermissions(source(moduleOf(ThingsController, RawController)), OPERATOR_AND_TENANT_KEYS),
    ]);

    expect(report.problems).toEqual([
      { level: 'fail', code: 'R7', message: R7_ACME_MANAGE },
      { level: 'warn', code: 'W1', message: W1_THINGS_AND_RAW },
    ]);
  });

  it('R7: fails an operator-scope key with no policy and no route', async () => {
    const report = await buildPluginRoutes([withPermissions(source(moduleOf()), OPERATOR_AND_TENANT_KEYS)]);

    expect(report.problems).toEqual([{ level: 'fail', code: 'R7', message: R7_ACME_MANAGE }]);
  });

  it('R7: gives no problem for the same key with a policy', async () => {
    const report = await buildPluginRoutes([
      withPermissions(source(moduleOf(MultiController), { default: 'operator' }), OPERATOR_AND_TENANT_KEYS),
    ]);

    expect(report.problems).toEqual([]);
  });

  it('R7: gives no problem for a tenant-scope key with no policy', async () => {
    const report = await buildPluginRoutes([withPermissions(source(moduleOf()), [OPERATOR_AND_TENANT_KEYS[1]])]);

    expect(report.problems).toEqual([]);
  });
});

describe('buildPluginRoutes after shareScopedModules', () => {
  const policy: PluginRoutePolicy = { default: 'tenant', public: ['listThings'] };

  it('lists only the plugin routes, and W1 counts no host route, when a nested module got a shared host module', async () => {
    const { root, nested } = pluginWithNestedScopedConsumer();
    const scoped = scopedHostModule();
    shareScopedModules(root, [scoped]);

    const report = await buildPluginRoutes([source(root)]);

    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, nested)).toContain(scoped);
    expect(report.routes.map((route) => `${route.controller}.${route.handler}`)).toEqual([
      'ThingsController.list',
      'ThingsController.get',
    ]);
    expect(report.problems).toEqual([
      {
        level: 'warn',
        code: 'W1',
        message:
          'Plugin "acme" declares no routePolicy: 2 routes have no audience, 1 are public by decorator, 0 are ' +
          'outside /api/v1/plugins/acme.',
      },
    ]);
  });

  it('gives no R1 and no R2 for a public host route outside the prefix behind a shared module', async () => {
    const { root } = pluginWithNestedScopedConsumer();
    shareScopedModules(root, [scopedHostModule()]);

    const report = await buildPluginRoutes([source(root, policy)]);

    expect(report.routes.map((route) => route.id)).toEqual(['listThings', 'getThing']);
    expect(report.problems).toEqual([]);
  });

  it('lists the same routes after a second shareScopedModules call with new scoped modules', async () => {
    const { root, nested } = pluginWithNestedScopedConsumer();
    shareScopedModules(root, [scopedHostModule()]);
    const first = await buildPluginRoutes([source(root, policy)]);
    shareScopedModules(root, [scopedHostModule()]);

    const second = await buildPluginRoutes([source(root, policy)]);

    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, nested)).toHaveLength(2);
    expect(second).toEqual(first);
    expect(second.routes.map((route) => route.id)).toEqual(['listThings', 'getThing']);
    expect(second.problems).toEqual([]);
  });

  it('still skips a host module that the instance before a module reset appended', async () => {
    const { root } = pluginWithNestedScopedConsumer();
    shareScopedModules(root, [scopedHostModule()]);
    vi.resetModules();
    const reloaded = await import('../plugin-route-policy');

    const report = await reloaded.buildPluginRoutes([source(root, policy)]);

    expect(reloaded.buildPluginRoutes).not.toBe(buildPluginRoutes);
    expect(report.routes.map((route) => route.id)).toEqual(['listThings', 'getThing']);
    expect(report.problems).toEqual([]);
  });
});

describe('assertPluginRoutePolicies', () => {
  it('assertPluginRoutePolicies logs each route, warns, and throws each failure', async () => {
    const failing = await buildPluginRoutes([source(moduleOf(ThingsController), { default: 'tenant' })]);
    const warning = await buildPluginRoutes([source(moduleOf(ThingsController, RawController))]);
    const logger = { log: vi.fn(), warn: vi.fn() };

    let thrown: unknown;
    try {
      assertPluginRoutePolicies({ routes: failing.routes, problems: [...failing.problems, ...warning.problems] }, logger);
    } catch (error) {
      thrown = error;
    }

    expect(logger.log).toHaveBeenCalledWith('plugin route acme GET /api/v1/plugins/acme/things listThings audience=tenant');
    expect(logger.log).toHaveBeenCalledTimes(failing.routes.length);
    expect(logger.warn).toHaveBeenCalledWith(W1_THINGS_AND_RAW);
    expect(thrown).toBeInstanceOf(PluginRoutePolicyError);
    expect(thrown).toHaveProperty('message', `plugin route policy failed\n[R1] ${R1_LIST_THINGS}`);
  });

  it('does not throw for a report with warnings only', async () => {
    const logger = { log: vi.fn(), warn: vi.fn() };
    const report = await buildPluginRoutes([source(moduleOf(ThingsController, RawController))]);

    expect(() => assertPluginRoutePolicies(report, logger)).not.toThrow();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe('PluginRouteTable', () => {
  it('the table answers for policy routes only', async () => {
    const withPolicy = await buildPluginRoutes([source(moduleOf(ThingsController), { default: 'tenant', public: ['listThings'] })]);
    const withoutPolicy = await buildPluginRoutes([{ ...source(moduleOf(OpenController)), pluginId: 'other' }]);
    const table = new PluginRouteTable();

    table.load([...withPolicy.routes, ...withoutPolicy.routes]);

    expect(table.audienceOf(ThingsController.prototype.list)).toBe('public');
    expect(table.audienceOf(ThingsController.prototype.get)).toBe('tenant');
    expect(table.audienceOf(OpenController.prototype.save)).toBeUndefined();
    expect(NO_PLUGIN_ROUTES.audienceOf({})).toBeUndefined();
  });
});
