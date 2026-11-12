import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { getFacility, getColocation } = vi.hoisted(() => ({ getFacility: vi.fn(), getColocation: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: {
    getFacility: { query: getFacility, useQuery: vi.fn() },
    getColocation: { query: getColocation, useQuery: vi.fn() },
  },
}));
vi.mock('~/hooks/use-is-instance-operator', () => ({
  useIsInstanceOperator: () => ({ isInstanceOperator: false, isPending: false }),
}));

import { Route as ColocationRoute } from './colocations/$colocationId/route';
import { Route as FacilityRoute } from './route';

const rootRoute = createRootRoute({
  component: Outlet,
  errorComponent: () => <p>Something Went Wrong</p>,
});
// Mounts the real routes under a bare root the way routeTree.gen.ts does, without the app shell.
Object.assign(FacilityRoute.options, {
  id: '/dcim/facilities/$facilityId',
  path: '/dcim/facilities/$facilityId',
  getParentRoute: () => rootRoute,
});
Object.assign(ColocationRoute.options, {
  id: '/dcim/facilities/$facilityId/colocations/$colocationId',
  path: '/dcim/facilities/$facilityId/colocations/$colocationId',
  getParentRoute: () => rootRoute,
});
const routeTree = rootRoute.addChildren([FacilityRoute, ColocationRoute]);
await preloadRouteChunks(FacilityRoute, ColocationRoute);

async function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    defaultNotFoundComponent: () => <p>Page not found</p>,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const missing = { status: 404, body: { message: 'Not found' } };

describe('facility and colocation deep links', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    getFacility.mockReset();
    getColocation.mockReset();
  });
  afterEach(cleanup);

  it('shows the facility not-found copy for an unknown facility', async () => {
    getFacility.mockResolvedValue(missing);

    await renderAt('/dcim/facilities/unknown-facility');

    expect(await screen.findByText('Facility not found.')).toBeInTheDocument();
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
  });

  it('shows the colocation not-found copy for an unknown colocation', async () => {
    getColocation.mockResolvedValue(missing);

    await renderAt('/dcim/facilities/f-1/colocations/unknown-colocation');

    expect(await screen.findByText('Colocation not found.')).toBeInTheDocument();
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
  });

  it('still shows the error page when the facility fails to load', async () => {
    getFacility.mockResolvedValue({ status: 500, body: { message: 'boom' } });

    await renderAt('/dcim/facilities/f-1');

    expect(await screen.findByText('Something Went Wrong')).toBeInTheDocument();
  });

  it('still shows the error page when the colocation fails to load', async () => {
    getColocation.mockResolvedValue({ status: 500, body: { message: 'boom' } });

    await renderAt('/dcim/facilities/f-1/colocations/c-1');

    expect(await screen.findByText('Something Went Wrong')).toBeInTheDocument();
  });
});
