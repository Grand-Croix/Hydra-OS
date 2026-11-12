// Proves a delete deep link renders its own not-found dialog when the parent record is missing:
// the layouts keep the outlet mounted, and the loaders resolve a 404 to null instead of throwing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type AnyRoute,
} from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { reads, calls } = vi.hoisted(() => ({
  reads: new Map<string, { status: number; body: { message: string } }>(),
  calls: new Map<string, number>(),
}));

vi.mock('~/lib/api', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  const read = (name: string) => {
    const query = () => {
      calls.set(name, (calls.get(name) ?? 0) + 1);
      return Promise.resolve(reads.get(name) ?? { status: 404, body: { message: 'not found' } });
    };
    return {
      query,
      useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) =>
        useQuery({ queryKey, queryFn: query, enabled: enabled ?? true }),
    };
  };
  const mutation = () => ({ useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) });
  return {
    tsr: {
      getVrf: read('getVrf'),
      getVrfDeleteImpact: read('getVrfDeleteImpact'),
      archiveVrf: mutation(),
      getBgpPeerGroup: read('getBgpPeerGroup'),
      deleteBgpPeerGroup: mutation(),
      getDcimRack: read('getDcimRack'),
      deleteDcimRack: mutation(),
      getDeviceModel: read('getDeviceModel'),
      deleteDeviceModel: mutation(),
      getDcimFrontPort: read('getDcimFrontPort'),
      deleteDcimFrontPort: mutation(),
      getDcimRearPort: read('getDcimRearPort'),
      deleteDcimRearPort: mutation(),
      getDcimPortDeleteImpact: read('getDcimPortDeleteImpact'),
    },
  };
});
vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({
    permissions: new Set<string>(),
    can: () => true,
    gate: () => ({ visible: true, disabled: false }),
    isLoading: false,
  }),
}));

import { Route as BgpPeerGroupDeleteRoute } from '~/routes/_app/bgp/peer-groups/$peerGroupId/delete';
import { Route as BgpPeerGroupRoute } from '~/routes/_app/bgp/peer-groups/$peerGroupId/route';
import { Route as FrontPortDeleteRoute } from '~/routes/_app/dcim/front-ports/$portId/delete';
import { Route as FrontPortRoute } from '~/routes/_app/dcim/front-ports/$portId/route';
import { Route as RackDeleteRoute } from '~/routes/_app/dcim/racks/$rackId/delete';
import { Route as RackRoute } from '~/routes/_app/dcim/racks/$rackId/route';
import { Route as RearPortDeleteRoute } from '~/routes/_app/dcim/rear-ports/$portId/delete';
import { Route as RearPortRoute } from '~/routes/_app/dcim/rear-ports/$portId/route';
import { Route as DeviceModelDeleteRoute } from '~/routes/_app/device-models/$modelId/delete';
import { Route as DeviceModelRoute } from '~/routes/_app/device-models/$modelId/route';
import { Route as VrfDeleteRoute } from '~/routes/_app/ipam/vrfs/$vrfId/delete';
import { Route as VrfRoute } from '~/routes/_app/ipam/vrfs/$vrfId/route';

const RECORD_ID = '3ca5df81-e8e7-49a4-bdb2-f0cd2f2e2ca8';
// The loader primes the cache and the mounted children refetch it once; a layout that unmounts and
// remounts its child instead loops, which is what the always-mounted outlet exists to prevent.
const REFETCH_BUDGET = 4;

interface DeleteCase {
  name: string;
  layoutRoute: AnyRoute;
  deleteRoute: AnyRoute;
  parentPath: string;
  endpoint: string;
  dialogTitle: string;
  layoutNotFound: string;
}

const cases: DeleteCase[] = [
  {
    name: 'vrf',
    layoutRoute: VrfRoute,
    deleteRoute: VrfDeleteRoute,
    parentPath: '/ipam/vrfs/$vrfId',
    endpoint: 'getVrf',
    dialogTitle: 'VRF not found',
    layoutNotFound: 'VRF not found.',
  },
  {
    name: 'bgp peer group',
    layoutRoute: BgpPeerGroupRoute,
    deleteRoute: BgpPeerGroupDeleteRoute,
    parentPath: '/bgp/peer-groups/$peerGroupId',
    endpoint: 'getBgpPeerGroup',
    dialogTitle: 'Peer group not found',
    layoutNotFound: 'BGP peer group not found.',
  },
  {
    name: 'rack',
    layoutRoute: RackRoute,
    deleteRoute: RackDeleteRoute,
    parentPath: '/dcim/racks/$rackId',
    endpoint: 'getDcimRack',
    dialogTitle: 'Rack not found',
    layoutNotFound: 'Rack not found.',
  },
  {
    name: 'device model',
    layoutRoute: DeviceModelRoute,
    deleteRoute: DeviceModelDeleteRoute,
    parentPath: '/device-models/$modelId',
    endpoint: 'getDeviceModel',
    dialogTitle: 'Device model not found',
    layoutNotFound: 'Device model not found.',
  },
  {
    name: 'front port',
    layoutRoute: FrontPortRoute,
    deleteRoute: FrontPortDeleteRoute,
    parentPath: '/dcim/front-ports/$portId',
    endpoint: 'getDcimFrontPort',
    dialogTitle: 'Front port not found',
    layoutNotFound: 'Front port not found.',
  },
  {
    name: 'rear port',
    layoutRoute: RearPortRoute,
    deleteRoute: RearPortDeleteRoute,
    parentPath: '/dcim/rear-ports/$portId',
    endpoint: 'getDcimRearPort',
    dialogTitle: 'Rear port not found',
    layoutNotFound: 'Rear port not found.',
  },
];

async function renderDeleteRoute({ layoutRoute, deleteRoute, parentPath }: DeleteCase) {
  const rootRoute = createRootRoute({
    component: Outlet,
    errorComponent: () => <p>Something Went Wrong</p>,
  });
  Object.assign(layoutRoute.options, { id: parentPath, path: parentPath, getParentRoute: () => rootRoute });
  Object.assign(deleteRoute.options, {
    id: `${parentPath}/delete`,
    path: '/delete',
    getParentRoute: () => layoutRoute,
  });
  const routeTree = rootRoute.addChildren([layoutRoute.addChildren([deleteRoute])]);
  await preloadRouteChunks(layoutRoute, deleteRoute);

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [`${parentPath.replace(/\$\w+/, RECORD_ID)}/delete`] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('delete deep link for a record that is gone', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    reads.clear();
    calls.clear();
  });
  afterEach(cleanup);

  it.each(cases)('$name shows the not-found dialog behind the layout not-found copy', async (deleteCase) => {
    reads.set(deleteCase.endpoint, { status: 404, body: { message: deleteCase.dialogTitle } });

    await renderDeleteRoute(deleteCase);

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(deleteCase.dialogTitle)).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Close']);
    expect(screen.getByText(deleteCase.layoutNotFound)).toBeInTheDocument();
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
    expect(calls.get(deleteCase.endpoint) ?? 0).toBeLessThanOrEqual(REFETCH_BUDGET);
  });

  it.each(cases)('$name still shows the error page when the record fails to load', async (deleteCase) => {
    reads.set(deleteCase.endpoint, { status: 500, body: { message: 'boom' } });

    await renderDeleteRoute(deleteCase);

    expect(await screen.findByText('Something Went Wrong')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
