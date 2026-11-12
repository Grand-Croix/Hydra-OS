// An unknown device id on a role detail route renders the layout's not-found copy, not the error page.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type AnyRoute,
} from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { reads } = vi.hoisted(() => ({
  reads: new Map<string, { status: number; body: { message: string } }>(),
}));

vi.mock('~/lib/api', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  const read = (name: string) => {
    const query = () => Promise.resolve(reads.get(name) ?? { status: 404, body: { message: 'not found' } });
    return {
      query,
      useQuery: ({ queryKey }: { queryKey: unknown[] }) => useQuery({ queryKey, queryFn: query }),
    };
  };
  return {
    tsr: {
      getSwitchById: read('getSwitchById'),
      getRouterById: read('getRouterById'),
      getPduById: read('getPduById'),
      getCduById: read('getCduById'),
      getPatchPanelById: read('getPatchPanelById'),
      getRackBrushById: read('getRackBrushById'),
    },
  };
});
vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ permissions: new Set<string>(), can: () => true, isLoading: false }),
}));

import { Route as CduRoute } from '~/routes/_app/dcim/cdus/$deviceId/route';
import { Route as PatchPanelRoute } from '~/routes/_app/dcim/patch-panels/$deviceId/route';
import { Route as PduRoute } from '~/routes/_app/dcim/pdus/$deviceId/route';
import { Route as RackBrushRoute } from '~/routes/_app/dcim/rack-brushes/$deviceId/route';
import { Route as RouterRoute } from '~/routes/_app/dcim/routers/$deviceId/route';
import { Route as SwitchRoute } from '~/routes/_app/dcim/switches/$deviceId/route';

const UNKNOWN_ID = '00000000-0000-0000-0000-00000000dead';

const cases: { name: string; route: AnyRoute; path: string; endpoint: string; notFound: string }[] = [
  { name: 'switch', route: SwitchRoute, path: '/dcim/switches', endpoint: 'getSwitchById', notFound: 'Switch' },
  { name: 'router', route: RouterRoute, path: '/dcim/routers', endpoint: 'getRouterById', notFound: 'Router' },
  { name: 'pdu', route: PduRoute, path: '/dcim/pdus', endpoint: 'getPduById', notFound: 'PDU' },
  { name: 'cdu', route: CduRoute, path: '/dcim/cdus', endpoint: 'getCduById', notFound: 'CDU' },
  {
    name: 'patch panel',
    route: PatchPanelRoute,
    path: '/dcim/patch-panels',
    endpoint: 'getPatchPanelById',
    notFound: 'Patch Panel',
  },
  {
    name: 'rack brush',
    route: RackBrushRoute,
    path: '/dcim/rack-brushes',
    endpoint: 'getRackBrushById',
    notFound: 'Rack Brush',
  },
];

async function renderAt({ route, path }: { route: AnyRoute; path: string }) {
  const rootRoute = createRootRoute({
    component: Outlet,
    errorComponent: () => <p>Something Went Wrong</p>,
  });
  Object.assign(route.options, {
    id: `${path}/$deviceId`,
    path: `${path}/$deviceId`,
    getParentRoute: () => rootRoute,
  });
  await preloadRouteChunks(route);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree: rootRoute.addChildren([route]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [`${path}/${UNKNOWN_ID}`] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('device role detail for an unknown id', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    reads.clear();
  });
  afterEach(cleanup);

  it.each(cases)('$name renders its not-found copy', async (deviceCase) => {
    reads.set(deviceCase.endpoint, { status: 404, body: { message: 'Not found' } });

    await renderAt(deviceCase);

    expect(await screen.findByText(`${deviceCase.notFound} not found.`)).toBeInTheDocument();
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
  });

  it.each(cases)('$name still shows the error page when the read fails', async (deviceCase) => {
    reads.set(deviceCase.endpoint, { status: 500, body: { message: 'boom' } });

    await renderAt(deviceCase);

    expect(await screen.findByText('Something Went Wrong')).toBeInTheDocument();
  });
});
