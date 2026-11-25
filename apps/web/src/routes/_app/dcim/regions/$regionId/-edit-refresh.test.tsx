import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

vi.mock('~/hooks/use-is-instance-operator', () => ({
  useIsInstanceOperator: () => ({ isInstanceOperator: true, isPending: false }),
}));

import { Route as EditRoute } from './edit';
import { Route as OverviewRoute } from './index';
import { Route as RegionRoute } from './route';

window.scrollTo = vi.fn();

const regionId = '7faaa6b6-09c2-46bd-9846-b0ea0678922d';
const initialRegion = {
  id: regionId,
  name: 'Edit Region',
  slug: 'edit-region',
  description: 'edit target',
  color: '#123456',
  priority: 110,
  centroidLat: 0.2,
  centroidLng: 0,
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    ],
  },
  zoneCount: 0,
  createdAt: '2026-11-07T01:24:00.000Z',
  updatedAt: '2026-11-07T01:24:00.000Z',
};
let stored = initialRegion;

const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method === 'PATCH' && typeof init.body === 'string') {
    const body: { name?: string } = JSON.parse(init.body);
    // The server re-derives the slug when a rename omits it.
    stored = { ...stored, ...body, slug: 'edit-region-renamed', updatedAt: '2026-11-07T01:28:41.000Z' };
  }
  return new Response(JSON.stringify(stored), { status: 200, headers: { 'content-type': 'application/json' } });
});

const rootRoute = createRootRoute({ component: Outlet });
// Mounts the real routes under a bare root without the app shell; the id keeps the pathless /_app segment the
// Overview's getRouteApi lookup expects.
Object.assign(RegionRoute.options, {
  id: '/_app/dcim/regions/$regionId',
  path: '/dcim/regions/$regionId',
  getParentRoute: () => rootRoute,
});
Object.assign(OverviewRoute.options, { id: '/', path: '/', getParentRoute: () => RegionRoute });
Object.assign(EditRoute.options, { id: '/edit', path: '/edit', getParentRoute: () => RegionRoute });
const routeTree = rootRoute.addChildren([RegionRoute.addChildren([OverviewRoute, EditRoute])]);
await preloadRouteChunks(RegionRoute, OverviewRoute, EditRoute);

function renderAt(path: string) {
  // The app's one-minute staleTime: the loader's fetchQuery serves the cache without refetching.
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function rowValue(label: string) {
  return screen.getAllByText(label, { selector: 'span' }).at(-1)?.parentElement?.lastElementChild?.textContent;
}

describe('region edit', () => {
  beforeEach(() => {
    stored = { ...initialRegion };
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the saved name and slug in the Overview card and breadcrumb right after Save Changes', async () => {
    const router = renderAt(`/dcim/regions/${regionId}`);
    await screen.findByText('Geographic grouping zones are assigned to by their coordinates.');
    expect(rowValue('Name')).toBe('Edit Region');

    await router.navigate({ to: '/dcim/regions/$regionId/edit', params: { regionId } });
    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Edit Region Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await screen.findByText('Geographic grouping zones are assigned to by their coordinates.');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(regionId),
      expect.objectContaining({ method: 'PATCH' }),
    );
    await waitFor(() => expect(rowValue('Name')).toBe('Edit Region Renamed'));
    expect(rowValue('Slug')).toBe('edit-region-renamed');

    // The app breadcrumb labels this crumb from the region match's loader data.
    const regionMatch = router.state.matches.find((match) => match.routeId === '/_app/dcim/regions/$regionId');
    expect(regionMatch?.loaderData).toMatchObject({ name: 'Edit Region Renamed', slug: 'edit-region-renamed' });
  });
});
