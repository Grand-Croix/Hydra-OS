// Mounts the real layout (loader included) and delete routes under a bare root with fetch answering 404,
// proving the delete route's not-found dialog renders through the layout and the shared query is not refetched in a loop.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

vi.mock('~/hooks/use-is-instance-operator', () => ({
  useIsInstanceOperator: () => ({ isInstanceOperator: true, isPending: false }),
}));

import { Route as ProviderDelete } from '~/routes/_app/circuits/providers/$providerId/delete';
import { Route as ProviderEdit } from '~/routes/_app/circuits/providers/$providerId/edit';
import { Route as ProviderLayout } from '~/routes/_app/circuits/providers/$providerId/route';
import { Route as IpAddressDelete } from '~/routes/_app/ipam/ip-addresses/$ipAddressId/delete';
import { Route as IpAddressEdit } from '~/routes/_app/ipam/ip-addresses/$ipAddressId/edit';
import { Route as IpAddressLayout } from '~/routes/_app/ipam/ip-addresses/$ipAddressId/route';
import { Route as IpRangeDelete } from '~/routes/_app/ipam/ip-ranges/$ipRangeId/delete';
import { Route as IpRangeEdit } from '~/routes/_app/ipam/ip-ranges/$ipRangeId/edit';
import { Route as IpRangeLayout } from '~/routes/_app/ipam/ip-ranges/$ipRangeId/route';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000001';

const rootRoute = createRootRoute({
  component: Outlet,
  errorComponent: () => <p>Something Went Wrong</p>,
});
Object.assign(IpAddressLayout.options, {
  id: '/_app/ipam/ip-addresses/$ipAddressId',
  path: '/ipam/ip-addresses/$ipAddressId',
  getParentRoute: () => rootRoute,
});
Object.assign(IpAddressDelete.options, { id: '/delete', path: '/delete', getParentRoute: () => IpAddressLayout });
Object.assign(IpAddressEdit.options, { id: '/edit', path: '/edit', getParentRoute: () => IpAddressLayout });
Object.assign(IpRangeLayout.options, {
  id: '/_app/ipam/ip-ranges/$ipRangeId',
  path: '/ipam/ip-ranges/$ipRangeId',
  getParentRoute: () => rootRoute,
});
Object.assign(IpRangeDelete.options, { id: '/delete', path: '/delete', getParentRoute: () => IpRangeLayout });
Object.assign(IpRangeEdit.options, { id: '/edit', path: '/edit', getParentRoute: () => IpRangeLayout });
Object.assign(ProviderLayout.options, {
  id: '/_app/circuits/providers/$providerId',
  path: '/circuits/providers/$providerId',
  getParentRoute: () => rootRoute,
});
Object.assign(ProviderDelete.options, { id: '/delete', path: '/delete', getParentRoute: () => ProviderLayout });
Object.assign(ProviderEdit.options, { id: '/edit', path: '/edit', getParentRoute: () => ProviderLayout });
const routeTree = rootRoute.addChildren([
  IpAddressLayout.addChildren([IpAddressDelete, IpAddressEdit]),
  IpRangeLayout.addChildren([IpRangeDelete, IpRangeEdit]),
  ProviderLayout.addChildren([ProviderDelete, ProviderEdit]),
]);
await preloadRouteChunks(
  IpAddressLayout,
  IpAddressDelete,
  IpAddressEdit,
  IpRangeLayout,
  IpRangeDelete,
  IpRangeEdit,
  ProviderLayout,
  ProviderDelete,
  ProviderEdit,
);

const cases = [
  {
    name: 'IP address',
    path: `/ipam/ip-addresses/${UNKNOWN_ID}`,
    apiPath: `/api/v1/ipam/ip-addresses/${UNKNOWN_ID}`,
    title: 'IP address not found',
    description: 'The IP address could not be found.',
  },
  {
    name: 'IP range',
    path: `/ipam/ip-ranges/${UNKNOWN_ID}`,
    apiPath: `/api/v1/ipam/ip-ranges/${UNKNOWN_ID}`,
    title: 'IP range not found',
    description: 'The IP range could not be found.',
  },
  {
    name: 'provider',
    path: `/circuits/providers/${UNKNOWN_ID}`,
    apiPath: `/api/v1/circuits/providers/${UNKNOWN_ID}`,
    title: 'Provider not found',
    description: 'The provider could not be found.',
  },
];

const fetchMock = vi.fn(
  async () =>
    new Response(JSON.stringify({ statusCode: 404, message: 'Not found', error: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    }),
);

async function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('ipam and provider delete route for an unknown id', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(cases)('$name: shows the delete route not-found dialog without a refetch loop', async (testCase) => {
    const { container } = await renderAt(`${testCase.path}/delete`);

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(testCase.title)).toBeInTheDocument();
    expect(within(dialog).getByText(testCase.description)).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Close']);
    expect(container.textContent).toContain(`${testCase.title}.`);
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(testCase.apiPath), expect.anything());

    const settled = fetchMock.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fetchMock.mock.calls.length).toBe(settled);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(testCase.title);
  });

  it.each(cases)('$name: renders the edit route for an unknown id without the error page', async (testCase) => {
    await renderAt(`${testCase.path}/edit`);

    expect(await screen.findByText(`${testCase.title}.`)).toBeInTheDocument();
    expect(screen.queryByText('Something Went Wrong')).toBeNull();
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  });
});
