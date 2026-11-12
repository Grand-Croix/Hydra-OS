import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, Outlet } from '@tanstack/react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const {
  getInventoryById,
  getOrganizationSshKeys,
  getDeploymentProjects,
  getOrganization,
  getCategoryPrices,
  getCategoryAvailability,
} = vi.hoisted(() => ({
  getInventoryById: vi.fn(),
  getOrganizationSshKeys: vi.fn(),
  getDeploymentProjects: vi.fn(),
  getOrganization: vi.fn(),
  getCategoryPrices: vi.fn(),
  getCategoryAvailability: vi.fn(),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getInventoryById: { query: getInventoryById },
    getOrganizationSshKeys: { query: getOrganizationSshKeys },
    getDeploymentProjects: { query: getDeploymentProjects },
    getOrganization: { query: getOrganization },
    getCategoryPrices: { query: getCategoryPrices },
    getCategoryAvailability: { query: getCategoryAvailability },
  },
}));

import { Route as CategoriesRoute } from '../categories';
import { Route as DeviceRoute } from '../$deviceId';

const rootRoute = createRootRoute({
  component: Outlet,
  errorComponent: () => <p>Something Went Wrong</p>,
});
// Mounts the real routes under a bare root the way routeTree.gen.ts does, without the app shell.
Object.assign(DeviceRoute.options, {
  id: '/inventory/$deviceId',
  path: '/inventory/$deviceId',
  getParentRoute: () => rootRoute,
});
Object.assign(CategoriesRoute.options, {
  id: '/inventory/categories',
  path: '/inventory/categories',
  getParentRoute: () => rootRoute,
});
const routeTree = rootRoute.addChildren([DeviceRoute, CategoriesRoute]);
await preloadRouteChunks(DeviceRoute, CategoriesRoute);

const MISSING_ID = '8539df6b-8692-4329-9eb4-86125719839c';
const listingKey = ['inventory-device', MISSING_ID];

// Loads (no render) through the mounted routes, so a loader throw lands on the route's error state.
async function loadAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return { router, queryClient };
}

function mockHealthySideQueries() {
  getOrganizationSshKeys.mockResolvedValue({ status: 200, body: { data: [] } });
  getDeploymentProjects.mockResolvedValue({ status: 200, body: { data: [] } });
  getOrganization.mockResolvedValue({ status: 200, body: { knownAccount: true } });
  getCategoryPrices.mockResolvedValue({ status: 200, body: { data: [] } });
  getCategoryAvailability.mockResolvedValue({ status: 200, body: { data: [] } });
}

beforeEach(() => {
  vi.resetAllMocks();
  mockHealthySideQueries();
});

describe('inventory routes for a missing listing', () => {
  it('redirects the detail URL to inventory categories instead of erroring', async () => {
    getInventoryById.mockResolvedValue({ status: 404, body: { message: 'Listing not found' } });

    const { router, queryClient } = await loadAt(`/inventory/${MISSING_ID}`);

    expect(router.state.location.pathname).toBe('/inventory/categories');
    expect(router.state.matches.some((match) => match.status === 'error')).toBe(false);
    expect(queryClient.getQueryData(listingKey)).toBeUndefined();
  });

  it('still errors the detail route when the listing fails for another reason', async () => {
    getInventoryById.mockResolvedValue({ status: 500, body: { message: 'boom' } });

    const { router } = await loadAt(`/inventory/${MISSING_ID}`);

    expect(router.state.location.pathname).toBe(`/inventory/${MISSING_ID}`);
    const failed = router.state.matches.find((match) => match.status === 'error');
    expect(failed?.error).toEqual(new Error('Failed to load device listing'));
  });

  it('drops the cached 404 when the detail route redirects, so a returning listing loads again', async () => {
    getInventoryById.mockResolvedValue({ status: 404, body: { message: 'Listing not found' } });

    const { queryClient } = await loadAt(`/inventory/${MISSING_ID}`);

    expect(queryClient.getQueryData(listingKey)).toBeUndefined();
    expect(getInventoryById).toHaveBeenCalledTimes(1);
  });
});
