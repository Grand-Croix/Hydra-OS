import type { PluginRouteDef, PluginRouteTable } from '@hydrahost/plugin-sdk';

export interface PluginRouteMatch {
  route: PluginRouteDef<unknown>;
  params: Record<string, string>;
}

function segmentsOf(path: string): string[] {
  return path.split('/').filter((segment) => segment !== '');
}

export function matchPluginRoute(table: PluginRouteTable, splat: string): PluginRouteMatch | null {
  const actual = segmentsOf(splat);
  for (const route of table) {
    const expected = segmentsOf(route.path);
    if (expected.length !== actual.length) continue;
    const params: Record<string, string> = {};
    const matches = expected.every((segment, index) => {
      const value = actual[index];
      if (value === undefined) return false;
      if (!segment.startsWith('$')) return segment === value;
      params[segment.slice(1)] = value;
      return true;
    });
    if (matches) return { route, params };
  }
  return null;
}
