import { Injectable, Logger, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { type AppRoute, type AppRouter, isAppRoute } from '@ts-rest/core';
import { TsRestAppRouteMetadataKey } from '@ts-rest/nest';

import { contract as hubContract } from '@repo/api-client';
import { isRecord } from '@repo/utils';
import type { RouteCapability } from '../../common/lab-capability';
import { declaredLabRoute } from '../../common/lab-route';
import { contract as labContract } from '../../contract';

interface RouteInfo {
  method: AppRoute['method'];
  path: string;
}

export function routeIdsOf(router: AppRouter, prefix = ''): Map<AppRoute, string> {
  const out = new Map<AppRoute, string>();
  for (const [key, value] of Object.entries(router)) {
    const id = prefix ? `${prefix}.${key}` : key;
    if (isAppRoute(value)) out.set(value, id);
    else for (const [route, nestedId] of routeIdsOf(value, id)) out.set(route, nestedId);
  }
  return out;
}

/** Lab capabilities come from the controllers' own `@LabRoute` metadata, the source `LabAuthGuard` reads. */
@Injectable()
export class RouteCapabilityIndex implements OnApplicationBootstrap {
  private readonly log = new Logger(RouteCapabilityIndex.name);
  private readonly labRoutes = new Map<string, RouteInfo & { capability: RouteCapability }>();
  private readonly hubRoutes = new Map<string, RouteInfo>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onApplicationBootstrap(): void {
    for (const [route, id] of routeIdsOf(hubContract))
      this.hubRoutes.set(id, { method: route.method, path: route.path });
    // keyed by the route object, so a metadata value is matched by identity rather than by shape
    const labIds = new Map<unknown, { route: AppRoute; id: string }>(
      [...routeIdsOf(labContract)].map(([route, id]) => [route, { route, id }]),
    );
    for (const wrapper of this.discovery.getControllers()) {
      const instance: unknown = wrapper.instance;
      if (!isRecord(instance)) continue;
      const proto: unknown = Object.getPrototypeOf(instance);
      if (!isRecord(proto)) continue;
      for (const name of this.scanner.getAllMethodNames(proto)) {
        const handler = proto[name];
        if (typeof handler !== 'function') continue;
        // @TsRestHandler stores { appRoute, routeKey }, not the route itself
        const meta: unknown = this.reflector.get(TsRestAppRouteMetadataKey, handler);
        if (!isRecord(meta)) continue;
        const hit = labIds.get(meta.appRoute);
        if (hit === undefined) continue;
        const { capability } = declaredLabRoute(this.reflector, handler);
        this.labRoutes.set(hit.id, { method: hit.route.method, path: hit.route.path, capability });
      }
    }
    this.log.log(`indexed ${this.labRoutes.size} lab routes and ${this.hubRoutes.size} hub routes`);
  }

  lab(route: string): (RouteInfo & { capability: RouteCapability }) | undefined {
    return this.labRoutes.get(route);
  }

  hub(route: string): RouteInfo | undefined {
    return this.hubRoutes.get(route);
  }

  exists(base: 'hub' | 'lab', route: string): boolean {
    return base === 'hub' ? this.hubRoutes.has(route) : this.labRoutes.has(route);
  }

  resolve(base: 'hub' | 'lab', route: string): { base: 'hub' | 'lab' } & RouteInfo {
    const info = base === 'hub' ? this.hub(route) : this.lab(route);
    if (!info) throw new NotFoundException(`unknown ${base} route '${route}'`);
    return { base, method: info.method, path: info.path };
  }
}
