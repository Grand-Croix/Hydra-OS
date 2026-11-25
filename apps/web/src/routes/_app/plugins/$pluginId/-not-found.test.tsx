import type { PluginRouteProps } from '@hydrahost/plugin-sdk';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { NotFound } from '~/components/not-found';
import type { PluginRegistry } from '~/plugin-host/registry';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

function KnownPluginPage({ splat }: PluginRouteProps) {
  if (splat === '') return <h2>Known Plugin Home</h2>;
  if (splat === 'widgets') return <h2>Known Plugin Widgets</h2>;
  throw notFound();
}

function BrokenPluginPage(): never {
  throw new Error('plugin exploded');
}

const registry: PluginRegistry = {
  slots: new Map(),
  publicRoutes: [],
  routes: new Map([
    [
      'known-plugin',
      {
        pluginId: 'known-plugin',
        route: { component: KnownPluginPage, label: 'Known' },
        table: [],
        audience: 'tenant',
      },
    ],
    [
      'broken-plugin',
      {
        pluginId: 'broken-plugin',
        route: { component: BrokenPluginPage, label: 'Broken' },
        table: [],
        audience: 'tenant',
      },
    ],
  ]),
};

vi.mock('@repo/auth/client', () => ({ useSession: () => ({ data: null }) }));
vi.mock('~/plugin-host/plugin-registry-provider', () => ({ usePluginRegistry: () => registry }));

import { Route as PluginSplatRoute } from './$';
import { Route as PluginRootRoute } from './index';

await preloadRouteChunks(PluginRootRoute, PluginSplatRoute);

// Stands in for the _app layout: the same notFoundComponent, a shell around the outlet.
function buildRouter(path: string) {
  const rootRoute = createRootRoute();
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: '_app',
    notFoundComponent: NotFound,
    component: () => (
      <div>
        <nav>app shell</nav>
        <Outlet />
      </div>
    ),
  });
  const pluginRoot = createRoute({
    getParentRoute: () => appRoute,
    path: 'plugins/$pluginId/',
    component: PluginRootRoute.options.component,
    notFoundComponent: PluginRootRoute.options.notFoundComponent,
  });
  const pluginSplat = createRoute({
    getParentRoute: () => appRoute,
    path: 'plugins/$pluginId/$',
    component: PluginSplatRoute.options.component,
    notFoundComponent: PluginSplatRoute.options.notFoundComponent,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([appRoute.addChildren([pluginRoot, pluginSplat])]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
}

async function renderAt(path: string) {
  const router = buildRouter(path);
  await router.load();
  render(<RouterProvider router={router} />);
}

describe('an unknown plugin id', () => {
  it.each(['/plugins/no-such-plugin', '/plugins/no-such-plugin/deep/path'])(
    'shows the NotFound page inside the app shell at %s',
    async (path) => {
      await renderAt(path);

      expect(await screen.findByRole('heading', { name: 'Page Not Found' }, { timeout: 10_000 })).toBeInTheDocument();
      expect(screen.getByText('app shell')).toBeInTheDocument();
    },
  );
});

describe('an unknown sub-path of a known plugin', () => {
  it.each(['/plugins/known-plugin/no-such-page', '/plugins/known-plugin/widgets/extra'])(
    'shows the NotFound page inside the app shell at %s',
    async (path) => {
      await renderAt(path);

      expect(await screen.findByRole('heading', { name: 'Page Not Found' }, { timeout: 10_000 })).toBeInTheDocument();
      expect(screen.getByText('app shell')).toBeInTheDocument();
      expect(screen.queryByText(/failed to render/)).not.toBeInTheDocument();
    },
  );
});

describe('a sub-path the plugin owns', () => {
  it.each([
    ['/plugins/known-plugin', 'Known Plugin Home'],
    ['/plugins/known-plugin/widgets', 'Known Plugin Widgets'],
  ])('still renders the plugin page at %s', async (path, heading) => {
    await renderAt(path);

    expect(await screen.findByRole('heading', { name: heading }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Page Not Found' })).not.toBeInTheDocument();
  });
});

describe('a plugin that throws a real error', () => {
  it('still shows the plugin error box instead of the NotFound page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    await renderAt('/plugins/broken-plugin/anything');

    expect(
      await screen.findByText(/failed to render: plugin exploded/, undefined, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Page Not Found' })).not.toBeInTheDocument();
  });
});
