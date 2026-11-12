import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { listPrefixLists } = vi.hoisted(() => ({ listPrefixLists: vi.fn() }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: object) => ({ options }),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    listPrefixLists: { useQuery: listPrefixLists },
    getPrefixList: { useQuery: vi.fn().mockReturnValue({ data: undefined, isPending: true }) },
  },
}));

function prefixList(n: number, name: string, family: 'ipv4' | 'ipv6', description: string | null = null) {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    description,
    family,
    organizationId: 'org-a',
    ruleCount: 0,
    sessionCount: 0,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  };
}

// Rows whose names and descriptions overlap differently, so a name-only search would narrow unlike a name-or-description one.
const PREFIX_LISTS = [
  prefixList(1, 'customer-v4', 'ipv4'),
  prefixList(2, 'customer-v6', 'ipv6'),
  prefixList(3, 'upstream-v4', 'ipv4', 'customer handoff'),
];

function page(lists: typeof PREFIX_LISTS) {
  return {
    data: {
      status: 200,
      body: { data: lists, meta: { page: 1, pageSize: 50, totalItems: lists.length, totalPages: 1 } },
    },
    isPending: false,
    isLoading: false,
    isFetching: false,
  };
}

// Narrows on the request's own query, so rows only shrink when the page sends search.
const filtered = (query: { search?: string }) =>
  PREFIX_LISTS.filter(
    (p) =>
      p.name.toLowerCase().includes((query.search ?? '').toLowerCase()) ||
      p.description?.toLowerCase().includes((query.search ?? '').toLowerCase()),
  );

import { Route } from './index';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

await preloadRouteChunks(Route);
const PrefixListsPage = Route.options.component;
if (!PrefixListsPage) throw new Error('prefix-lists route has no component');
const rootRoute = createRootRoute({ component: () => <PrefixListsPage /> });

async function renderPrefixListsPage(initialSearch = '') {
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: [`/bgp/prefix-lists${initialSearch}`] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const type = (term: string) =>
  fireEvent.change(screen.getByLabelText('Search prefix lists'), { target: { value: term } });

const requestQueries = () =>
  listPrefixLists.mock.calls.map(
    (call) => (call[0] as { queryData: { query: Record<string, unknown> } }).queryData.query,
  );

describe('PrefixListsPage search', () => {
  beforeEach(() => {
    listPrefixLists.mockClear();
    listPrefixLists.mockImplementation(({ queryData }: { queryData: { query: { search?: string } } }) =>
      page(filtered(queryData.query)),
    );
  });

  it('sends the URL search term on initial load and narrows the rows', async () => {
    await renderPrefixListsPage('?search=upstream');

    expect(await screen.findByText('upstream-v4')).toBeInTheDocument();
    expect(requestQueries()[0]?.search).toBe('upstream');
    expect(screen.queryByText('customer-v4')).not.toBeInTheDocument();
  });

  it('matches a description too, not just the name', async () => {
    await renderPrefixListsPage('?search=handoff');

    expect(await screen.findByText('upstream-v4')).toBeInTheDocument();
    expect(screen.queryByText('customer-v4')).not.toBeInTheDocument();
    expect(screen.queryByText('customer-v6')).not.toBeInTheDocument();
  });

  it('fires a new filtered request for the term typed into the search box', async () => {
    await renderPrefixListsPage();

    expect(await screen.findByText('customer-v4')).toBeInTheDocument();

    type('v6');

    await waitFor(
      () => {
        expect(screen.queryByText('customer-v4')).not.toBeInTheDocument();
        expect(screen.getByText('customer-v6')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    expect(requestQueries().at(-1)?.search).toBe('v6');
  });

  it('shows the empty state for a term matching nothing, then restores the list when cleared', async () => {
    await renderPrefixListsPage();

    expect(await screen.findByText('customer-v4')).toBeInTheDocument();

    type('zzz-no-match');

    await waitFor(() => expect(screen.getByText('No prefix lists found')).toBeInTheDocument(), { timeout: 3000 });
    expect(screen.queryByText('customer-v4')).not.toBeInTheDocument();

    type('');

    await waitFor(() => expect(screen.getByText('customer-v4')).toBeInTheDocument(), { timeout: 3000 });
  });

  it('sends no search value when the URL has none', async () => {
    await renderPrefixListsPage();

    expect(await screen.findByText('customer-v4')).toBeInTheDocument();
    expect(requestQueries()[0]?.search).toBeUndefined();
    expect(screen.getByText('customer-v6')).toBeInTheDocument();
  });
});
