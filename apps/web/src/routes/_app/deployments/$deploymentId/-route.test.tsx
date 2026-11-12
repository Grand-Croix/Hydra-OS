import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { getDeploymentById } = vi.hoisted(() => ({ getDeploymentById: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: {
    getDeploymentById: { query: getDeploymentById, useQuery: vi.fn() },
  },
}));
vi.mock('~/hooks/use-device-events', () => ({ useDeploymentEvents: vi.fn() }));

import { Route as DeploymentRoute } from './route';

const rootRoute = createRootRoute({
  component: Outlet,
  errorComponent: () => <p>Something Went Wrong</p>,
});
// Mounts the real route under a bare root the way routeTree.gen.ts does, without the app shell.
Object.assign(DeploymentRoute.options, {
  id: '/deployments/$deploymentId',
  path: '/deployments/$deploymentId',
  getParentRoute: () => rootRoute,
});
const routeTree = rootRoute.addChildren([DeploymentRoute]);
await preloadRouteChunks(DeploymentRoute);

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

describe('deployment deep links', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    getDeploymentById.mockReset();
  });
  afterEach(cleanup);

  it('shows the deployment not-found copy for an unknown deployment', async () => {
    getDeploymentById.mockResolvedValue({ status: 404, body: { message: 'Not found' } });

    await renderAt('/deployments/deadbeef-0000-0000-0000-000000000000');

    expect(await screen.findByText('Deployment not found.')).toBeInTheDocument();
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
  });

  it('still shows the error page when the deployment fails to load', async () => {
    getDeploymentById.mockResolvedValue({ status: 500, body: { message: 'boom' } });

    await renderAt('/deployments/d-1');

    expect(await screen.findByText('Something Went Wrong')).toBeInTheDocument();
  });
});
