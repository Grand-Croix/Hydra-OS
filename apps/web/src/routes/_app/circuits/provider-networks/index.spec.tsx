import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { listProviderNetworks } = vi.hoisted(() => ({ listProviderNetworks: vi.fn() }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: object) => ({ options }),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    listProviderNetworks: { useQuery: listProviderNetworks },
    getProviderNetwork: { useQuery: vi.fn().mockReturnValue({ data: undefined, isPending: true }) },
    listProviders: { useQuery: vi.fn().mockReturnValue({ data: undefined, isPending: true }) },
    getPluginHostContext: { useQuery: vi.fn().mockReturnValue({ data: undefined, isPending: true }) },
  },
}));

function providerNetwork(n: number, name: string, providerId: string, description: string | null = null) {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    description,
    comments: null,
    providerId,
    provider: { id: providerId, name: providerId === 'provider-a' ? 'Cogent' : 'Zayo' },
    circuitCount: 0,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  };
}

// Rows whose names and descriptions overlap differently, so a name-only search would narrow unlike a name-or-description one.
const NETWORKS = [
  providerNetwork(1, 'cogent-mpls', 'provider-a', 'Core MPLS backbone'),
  providerNetwork(2, 'cogent-metro', 'provider-a'),
  providerNetwork(3, 'zayo-transit', 'provider-b'),
];

function page(networks: typeof NETWORKS) {
  return {
    data: {
      status: 200,
      body: { data: networks, meta: { page: 1, pageSize: 50, totalItems: networks.length, totalPages: 1 } },
    },
    isPending: false,
    isLoading: false,
    isFetching: false,
  };
}

// Narrows on the request's own query, so rows only shrink when the page sends search.
const filtered = (query: { search?: string }) =>
  NETWORKS.filter(
    (n) =>
      n.name.toLowerCase().includes((query.search ?? '').toLowerCase()) ||
      n.description?.toLowerCase().includes((query.search ?? '').toLowerCase()),
  );

import { Route } from './index';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

await preloadRouteChunks(Route);
const ProviderNetworksPage = Route.options.component;
if (!ProviderNetworksPage) throw new Error('provider-networks route has no component');
const rootRoute = createRootRoute({ component: () => <ProviderNetworksPage /> });

async function renderProviderNetworksPage(initialSearch = '') {
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: [`/circuits/provider-networks${initialSearch}`] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const type = (term: string) =>
  fireEvent.change(screen.getByLabelText('Search provider networks'), { target: { value: term } });

const requestQueries = () =>
  listProviderNetworks.mock.calls.map(
    (call) => (call[0] as { queryData: { query: Record<string, unknown> } }).queryData.query,
  );

describe('ProviderNetworksPage search', () => {
  beforeEach(() => {
    listProviderNetworks.mockClear();
    listProviderNetworks.mockImplementation(({ queryData }: { queryData: { query: { search?: string } } }) =>
      page(filtered(queryData.query)),
    );
  });

  it('sends the URL search term on initial load and narrows the rows', async () => {
    await renderProviderNetworksPage('?search=zayo');

    expect(await screen.findByText('zayo-transit')).toBeInTheDocument();
    expect(requestQueries()[0]?.search).toBe('zayo');
    expect(screen.queryByText('cogent-mpls')).not.toBeInTheDocument();
  });

  it('matches a description too, not just the name', async () => {
    await renderProviderNetworksPage('?search=transit');

    expect(await screen.findByText('zayo-transit')).toBeInTheDocument();
    expect(screen.queryByText('cogent-mpls')).not.toBeInTheDocument();
    expect(screen.queryByText('cogent-metro')).not.toBeInTheDocument();
  });

  it('fires a new filtered request for the term typed into the search box', async () => {
    await renderProviderNetworksPage();

    expect(await screen.findByText('cogent-mpls')).toBeInTheDocument();

    type('mpls');

    await waitFor(
      () => {
        expect(screen.queryByText('zayo-transit')).not.toBeInTheDocument();
        expect(screen.getByText('cogent-mpls')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    expect(requestQueries().at(-1)?.search).toBe('mpls');
  });

  it('shows the empty state for a term matching nothing, then restores the list when cleared', async () => {
    await renderProviderNetworksPage();

    expect(await screen.findByText('cogent-mpls')).toBeInTheDocument();

    type('zzz-no-match');

    await waitFor(() => expect(screen.getByText('No provider networks found')).toBeInTheDocument(), { timeout: 3000 });
    expect(screen.queryByText('cogent-mpls')).not.toBeInTheDocument();

    type('');

    await waitFor(() => expect(screen.getByText('cogent-mpls')).toBeInTheDocument(), { timeout: 3000 });
  });

  it('sends no search value when the URL has none', async () => {
    await renderProviderNetworksPage();

    expect(await screen.findByText('cogent-mpls')).toBeInTheDocument();
    expect(requestQueries()[0]?.search).toBeUndefined();
    expect(screen.getByText('zayo-transit')).toBeInTheDocument();
  });
});
