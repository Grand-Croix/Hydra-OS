import { pluginRoutePrefix } from '@hydrahost/plugin-runtime';
import type { GatedRouteAudience, PluginManifest, PluginRoutePolicy, RouteAudience } from '@hydrahost/plugin-sdk';
import type { LoggerService } from '@nestjs/common';
import { operatorScopeKeys } from '@repo/auth/rbac';
import { isAppRoute } from '@ts-rest/core';

import { collectModuleControllers, controllerHandlers, type ClassRef } from '../common/controller-route-paths';
import { isAppendedScopedModule } from './scoped-module-imports';

export interface PluginRouteSource {
  pluginId: string;
  manifest: Pick<PluginManifest, 'routePolicy' | 'contract' | 'permissions'>;
  moduleClass: ClassRef;
  /** declared ∩ granted, from pluginCapabilities */
  publicRoutes: readonly string[];
}

// one backend handler path; not the frontend PluginRoute of the SDK
export interface PluginRoute {
  pluginId: string;
  controller: string;
  handler: string;
  ref: object;
  method: string;
  path: string;
  id: string;
  audience: RouteAudience | 'undeclared';
  publicMark: boolean;
}

export interface PluginRouteProblem {
  level: 'fail' | 'warn';
  code: string;
  message: string;
}

export interface PluginRouteReport {
  routes: PluginRoute[];
  problems: PluginRouteProblem[];
}

// a manifest is untrusted input, so the types do not bind the audience values it holds
const GATED_AUDIENCES: Record<GatedRouteAudience, true> = { tenant: true, operator: true, staff: true };

export class PluginRoutePolicyError extends Error {
  readonly problems: readonly PluginRouteProblem[];

  constructor(problems: readonly PluginRouteProblem[]) {
    super(
      ['plugin route policy failed', ...problems.map((problem) => `[${problem.code}] ${problem.message}`)].join('\n'),
    );
    this.name = 'PluginRoutePolicyError';
    this.problems = problems;
  }
}

export async function buildPluginRoutes(sources: readonly PluginRouteSource[]): Promise<PluginRouteReport> {
  const report: PluginRouteReport = { routes: [], problems: [] };
  for (const source of sources) {
    const routes = await routesOf(source);
    const policy = source.manifest.routePolicy;
    report.routes.push(...routes);
    report.problems.push(
      ...(policy
        ? policyProblems(source.pluginId, policy, routes)
        : undeclaredProblems(source.pluginId, routes, source.manifest.permissions ?? [])),
    );
  }
  return report;
}

export function assertPluginRoutePolicies(
  report: PluginRouteReport,
  logger: Pick<LoggerService, 'log' | 'warn'>,
): void {
  for (const route of report.routes) {
    logger.log(`plugin route ${route.pluginId} ${route.method} ${route.path} ${route.id} audience=${route.audience}`);
  }
  for (const problem of report.problems) if (problem.level === 'warn') logger.warn(problem.message);
  const failures = report.problems.filter((problem) => problem.level === 'fail');
  if (failures.length > 0) throw new PluginRoutePolicyError(failures);
}

async function routesOf({ pluginId, manifest, moduleClass, publicRoutes }: PluginRouteSource): Promise<PluginRoute[]> {
  const contractIds = contractRouteIds(manifest.contract);
  const policy = manifest.routePolicy;
  const audienceOf: (id: string) => PluginRoute['audience'] = policy
    ? audienceLookup(policy, publicRoutes)
    : () => 'undeclared';
  // a scoped host module appended to a nested plugin module imports host controllers, which are not plugin routes
  const controllers = await collectModuleControllers(moduleClass, isAppendedScopedModule);
  return controllers.flatMap((controller) =>
    controllerHandlers(controller).flatMap((handler) =>
      handler.paths.map((path) => {
        const id = contractIds.get(`${handler.method} ${path}`) ?? `${handler.method}:${path}`;
        return {
          pluginId,
          controller: controller.name,
          handler: handler.name,
          ref: handler.ref,
          method: handler.method,
          path,
          id,
          audience: audienceOf(id),
          publicMark: handler.publicMark,
        };
      }),
    ),
  );
}

function contractRouteIds(contract: PluginManifest['contract']): Map<string, string> {
  const ids = new Map<string, string>();
  for (const [key, route] of Object.entries(contract ?? {})) {
    if (isAppRoute(route)) ids.set(`${route.method} ${route.path}`, key);
  }
  return ids;
}

function audienceLookup(policy: PluginRoutePolicy, publicIds: Iterable<string>): (id: string) => RouteAudience {
  const isPublic = new Set(publicIds);
  const overrides = new Map(Object.entries(policy.overrides ?? {}));
  return (id) => (isPublic.has(id) ? 'public' : (overrides.get(id) ?? policy.default));
}

function policyProblems(
  pluginId: string,
  policy: PluginRoutePolicy,
  routes: readonly PluginRoute[],
): PluginRouteProblem[] {
  const problems: PluginRouteProblem[] = [];
  const prefix = pluginRoutePrefix(pluginId);
  const declared = new Set(policy.public ?? []);
  const overrideIds = Object.keys(policy.overrides ?? {});

  for (const route of routes) {
    if (route.publicMark && !declared.has(route.id)) {
      problems.push(
        fail(
          'R1',
          `Plugin "${pluginId}" route ${describeRoute(route)} is marked public, and routePolicy.public does not list ` +
            `"${route.id}". Fix: add "${route.id}" to routePolicy.public and grant route:public:${route.id}, or ` +
            'remove @PublicRoute().',
        ),
      );
    }
    if (isOutside(route.path, prefix)) {
      problems.push(
        fail(
          'R2',
          `Plugin "${pluginId}" route ${describeRoute(route)} is outside ${prefix}. Fix: move the route under the plugin prefix.`,
        ),
      );
    }
  }

  const ids = [...new Set(routes.map((route) => route.id))];
  const named: [string, readonly string[]][] = [
    ['public', [...declared]],
    ['overrides', overrideIds],
  ];
  for (const [field, entries] of named) {
    for (const entry of entries.filter((name) => !ids.includes(name))) {
      problems.push(
        fail(
          'R3',
          `Plugin "${pluginId}" routePolicy.${field} names "${entry}", and no route of the plugin has that id. ` +
            `Route ids: ${ids.join(', ') || 'none'}.`,
        ),
      );
    }
  }

  for (const id of overrideIds.filter((name) => declared.has(name))) {
    problems.push(
      fail(
        'R4',
        `Plugin "${pluginId}" routePolicy names "${id}" in public and in overrides. A route has one audience.`,
      ),
    );
  }

  for (const audience of new Set([policy.default, ...Object.values(policy.overrides ?? {})])) {
    if (Object.hasOwn(GATED_AUDIENCES, audience)) continue;
    problems.push(
      fail(
        'R5',
        `Plugin "${pluginId}" routePolicy uses the audience "${audience}". The audiences are tenant, operator and ` +
          'staff. A route is public only through routePolicy.public and a route:public grant.',
      ),
    );
  }

  // the table holds one audience for each handler, so both the granted and the declared audiences must agree
  const declaredAudienceOf = audienceLookup(policy, declared);
  const byHandler = new Map<object, PluginRoute[]>();
  for (const route of routes) byHandler.set(route.ref, [...(byHandler.get(route.ref) ?? []), route]);
  for (const handlerRoutes of byHandler.values()) {
    const [first] = handlerRoutes;
    const granted = new Set(handlerRoutes.map((route) => route.audience));
    const declaredAudiences = new Set(handlerRoutes.map((route) => declaredAudienceOf(route.id)));
    if (granted.size === 1 && declaredAudiences.size === 1) continue;
    problems.push(
      fail(
        'R6',
        `Plugin "${pluginId}" handler ${first.controller}.${first.handler} serves ` +
          `${handlerRoutes.map((route) => route.path).join(', ')} with more than one audience. Fix: give each path ` +
          'the same audience.',
      ),
    );
  }

  return problems;
}

function undeclaredProblems(
  pluginId: string,
  routes: readonly PluginRoute[],
  permissions: NonNullable<PluginManifest['permissions']>,
): PluginRouteProblem[] {
  const problems = [...operatorScopeKeys(permissions)].map((key) =>
    fail(
      'R7',
      `Plugin "${pluginId}" declares the operator-scope permission ${key} and no routePolicy. Fix: add routePolicy ` +
        'to the manifest of the plugin.',
    ),
  );
  if (routes.length === 0) return problems;
  const prefix = pluginRoutePrefix(pluginId);
  const marked = routes.filter((route) => route.publicMark).length;
  const outside = routes.filter((route) => isOutside(route.path, prefix)).length;
  return [
    ...problems,
    {
      level: 'warn',
      code: 'W1',
      message:
        `Plugin "${pluginId}" declares no routePolicy: ${routes.length} routes have no audience, ${marked} are ` +
        `public by decorator, ${outside} are outside ${prefix}.`,
    },
  ];
}

function isOutside(path: string, prefix: string): boolean {
  return path !== prefix && !path.startsWith(`${prefix}/`);
}

function describeRoute(route: PluginRoute): string {
  return `${route.method} ${route.path} (${route.controller}.${route.handler})`;
}

function fail(code: string, message: string): PluginRouteProblem {
  return { level: 'fail', code, message };
}
