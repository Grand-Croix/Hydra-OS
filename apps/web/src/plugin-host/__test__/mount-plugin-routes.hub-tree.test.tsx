// mountPluginRouteTables on the generated route tree of the hub. It pins the router members that the mount calls
// and that the router docs do not list: setRoutes, buildRouteTree and resolvePathCache.
import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';

import { routeTree } from '~/routeTree.gen';

import { mountPluginRouteTables } from '../mount-plugin-routes';
import type { PluginRegistry } from '../registry';

import { createQueryClient, PLUGIN_ID, routes } from './fixtures/route-table-plugin';

const SPLAT_BRANCH = ['__root__', '/_app', '/_app/plugins/$pluginId/$'];

function registryOf(entries: PluginRegistry['routes']): PluginRegistry {
  return { slots: new Map(), publicRoutes: [], routes: entries };
}

describe('mountPluginRouteTables on the hub route tree', () => {
  it('matches compiled plugin routes below the file-based app layout and leaves the other routes alone', () => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/'] }),
      context: { queryClient: createQueryClient() },
    });
    const invalidate = vi.spyOn(router, 'invalidate').mockResolvedValue();
    const clearPathCache = vi.spyOn(router.resolvePathCache, 'clear');
    const options = { router, parentRouteId: '/_app', canAccess: () => true, canEnter: () => true };
    const idsAt = (path: string) => router.getMatchedRoutes(path)[0].map((route) => route.id);
    const coreCount = Object.keys(router.routesById).length;
    const dashboardBranch = idsAt('/dashboard');
    expect(idsAt('/plugins/acme/items/1')).toEqual(SPLAT_BRANCH);

    mountPluginRouteTables(
      options,
      registryOf(
        new Map([
          [
            PLUGIN_ID,
            {
              pluginId: PLUGIN_ID,
              route: { component: () => null, label: 'Acme' },
              table: routes,
              audience: 'tenant',
            },
          ],
        ]),
      ),
    );

    expect(idsAt('/plugins/acme/items/1')).toEqual([
      '__root__',
      '/_app',
      '/_app/plugins/acme',
      '/_app/plugins/acme/items/$itemId',
      '/_app/plugins/acme/items/$itemId/',
    ]);
    expect(idsAt('/plugins/operator-hub/users')).toEqual(SPLAT_BRANCH);
    expect(idsAt('/dashboard')).toEqual(dashboardBranch);
    expect(Object.keys(router.routesById)).toHaveLength(coreCount + routes.length + 2);
    expect(clearPathCache).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);

    mountPluginRouteTables(options, registryOf(new Map()));

    expect(idsAt('/plugins/acme/items/1')).toEqual(SPLAT_BRANCH);
    expect(idsAt('/dashboard')).toEqual(dashboardBranch);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
});
