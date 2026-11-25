import type { RouteAudience } from '@hydrahost/plugin-sdk';

import type { PluginRoute } from './plugin-route-policy';

export interface PluginRouteLookup {
  audienceOf(handler: object): RouteAudience | undefined;
}

export const PLUGIN_ROUTE_TABLE = Symbol.for('@hydrahost/plugin-host/PLUGIN_ROUTE_TABLE');

export const NO_PLUGIN_ROUTES: PluginRouteLookup = { audienceOf: () => undefined };

// a lookup by Nest handler for the guards; not the frontend PluginRouteTable of the SDK
export class PluginRouteTable implements PluginRouteLookup {
  private audiences = new WeakMap<object, RouteAudience>();

  /** keeps only the routes of plugins with a policy: an undeclared route stays on the decorator */
  load(routes: readonly Pick<PluginRoute, 'ref' | 'audience'>[]): void {
    this.audiences = new WeakMap();
    for (const route of routes) if (route.audience !== 'undeclared') this.audiences.set(route.ref, route.audience);
  }

  audienceOf(handler: object): RouteAudience | undefined {
    return this.audiences.get(handler);
  }
}

export const hubPluginRouteTable = new PluginRouteTable();
