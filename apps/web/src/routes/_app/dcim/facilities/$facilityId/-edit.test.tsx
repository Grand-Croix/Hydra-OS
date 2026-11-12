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
import { Route as MetadataRoute } from './metadata';
import { Route as FacilityRoute } from './route';

window.scrollTo = vi.fn();

const facilityId = 'f1817e93-3049-46fb-821a-0c6128529295';
const initialFacility = {
  id: facilityId,
  name: 'GR2B1 Meta Fac',
  operator: null,
  website: null,
  notes: null,
  colocationCount: 0,
  contactCount: 0,
  contacts: [],
  createdAt: '2026-11-05T01:44:25.000Z',
  updatedAt: '2026-11-05T01:44:25.000Z',
};
let stored = initialFacility;

const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method === 'PATCH' && typeof init.body === 'string') {
    stored = { ...stored, ...JSON.parse(init.body), updatedAt: '2026-11-05T01:45:38.657Z' };
  }
  return new Response(JSON.stringify(stored), { status: 200, headers: { 'content-type': 'application/json' } });
});

const rootRoute = createRootRoute({ component: Outlet });
// Mounts the real routes under a bare root the way routeTree.gen.ts does, without the app shell; the id keeps
// the pathless /_app segment the tabs' getRouteApi lookups expect.
Object.assign(FacilityRoute.options, {
  id: '/_app/dcim/facilities/$facilityId',
  path: '/dcim/facilities/$facilityId',
  getParentRoute: () => rootRoute,
});
Object.assign(OverviewRoute.options, { id: '/', path: '/', getParentRoute: () => FacilityRoute });
Object.assign(EditRoute.options, { id: '/edit', path: '/edit', getParentRoute: () => FacilityRoute });
Object.assign(MetadataRoute.options, { id: '/metadata', path: '/metadata', getParentRoute: () => FacilityRoute });
const routeTree = rootRoute.addChildren([FacilityRoute.addChildren([OverviewRoute, EditRoute, MetadataRoute])]);
await preloadRouteChunks(FacilityRoute, OverviewRoute, EditRoute, MetadataRoute);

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

const minute = (iso: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

function rowValue(label: string) {
  return screen.getByText(label, { selector: 'span' }).parentElement?.lastElementChild?.textContent;
}

describe('facility edit', () => {
  beforeEach(() => {
    stored = { ...initialFacility };
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the saved Notes and the new Updated time right after Save Changes', async () => {
    const router = renderAt(`/dcim/facilities/${facilityId}/metadata`);
    await screen.findByText('Record identifiers and timestamps.');
    expect(rowValue('Updated')).toBe(minute(initialFacility.updatedAt));

    await router.navigate({ to: '/dcim/facilities/$facilityId/edit', params: { facilityId } });
    const notes = await screen.findByLabelText('Notes');
    fireEvent.change(notes, { target: { value: 'gr2b1 edited' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await screen.findByText('Site operator that owns colocations and their zones.');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(facilityId),
      expect.objectContaining({ method: 'PATCH' }),
    );
    await waitFor(() => expect(rowValue('Notes')).toBe('gr2b1 edited'));

    await router.navigate({ to: '/dcim/facilities/$facilityId/metadata', params: { facilityId } });
    await screen.findByText('Record identifiers and timestamps.');
    await waitFor(() => expect(rowValue('Updated')).toBe(minute('2026-11-05T01:45:38.657Z')));
    expect(rowValue('Created')).toBe(minute(initialFacility.createdAt));
  });
});
