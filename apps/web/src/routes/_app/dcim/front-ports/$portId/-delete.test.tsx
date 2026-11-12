import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { getDcimFrontPort, frontPortResponse } = vi.hoisted(() => ({
  getDcimFrontPort: vi.fn(),
  frontPortResponse: { current: {} },
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getDcimFrontPort: {
      query: getDcimFrontPort,
      useQuery: () => ({ data: frontPortResponse.current, isPending: false }),
    },
    getDcimPortDeleteImpact: { useQuery: () => ({ data: undefined }) },
    deleteDcimFrontPort: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
  },
}));
vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ gate: () => ({ visible: true, disabled: false }) }),
}));

import { Route as DeleteRoute } from './delete';
import { Route as FrontPortRoute } from './route';

const rootRoute = createRootRoute({
  component: Outlet,
  errorComponent: () => <p>Something Went Wrong</p>,
});
// Mounts the real routes under a bare root the way routeTree.gen.ts does, without the app shell.
Object.assign(FrontPortRoute.options, {
  id: '/dcim/front-ports/$portId',
  path: '/dcim/front-ports/$portId',
  getParentRoute: () => rootRoute,
});
Object.assign(DeleteRoute.options, {
  id: '/dcim/front-ports/$portId/delete',
  path: '/delete',
  getParentRoute: () => FrontPortRoute,
});
const routeTree = rootRoute.addChildren([FrontPortRoute.addChildren([DeleteRoute])]);
await preloadRouteChunks(FrontPortRoute, DeleteRoute);

async function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function answer(response: { status: number; body: { message: string } }) {
  getDcimFrontPort.mockResolvedValue(response);
  frontPortResponse.current = response;
}

describe('front port delete deep link', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    getDcimFrontPort.mockReset();
  });
  afterEach(cleanup);

  it('shows the not-found dialog with only Close for a deleted front port', async () => {
    answer({ status: 404, body: { message: 'Front port not found' } });

    await renderAt('/dcim/front-ports/3ca5df81-e8e7-49a4-bdb2-f0cd2f2e2ca8/delete');

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Front port not found')).toBeInTheDocument();
    expect(within(dialog).getByText('The front port could not be found.')).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Close']);
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
  });

  it('still shows the error page when the front port fails to load', async () => {
    answer({ status: 500, body: { message: 'boom' } });

    await renderAt('/dcim/front-ports/3ca5df81-e8e7-49a4-bdb2-f0cd2f2e2ca8/delete');

    expect(await screen.findByText('Something Went Wrong')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
