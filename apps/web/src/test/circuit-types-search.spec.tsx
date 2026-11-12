// Proves the circuit types list forwards its search term to GET /circuits/circuit-types; the fetch stub filters on the
// request's own search param and answers every other request with an empty page.
import type { CircuitType } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tsr } from '~/lib/api';
import { Route as CircuitTypesRoute } from '~/routes/_app/circuits/circuit-types/index';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

// Under autoCodeSplitting the page is a lazy chunk; importing it here, outside any test timeout, keeps a
// slow chunk transform on a loaded runner from starving the first tests' waitFor.
await preloadRouteChunks(CircuitTypesRoute);

function circuitType(n: number, name: string): CircuitType {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    slug: name,
    color: null,
    description: null,
    circuitCount: 0,
    createdAt: new Date('2026-10-28T01:57:00Z'),
    updatedAt: new Date('2026-10-28T01:57:00Z'),
  };
}

const CIRCUIT_TYPES = [
  circuitType(1, 'scn-260-type-a1'),
  circuitType(2, 'scn-260-type-a2'),
  circuitType(3, 'scn-260-type-b1'),
];

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const search = url.searchParams.get('search') ?? '';
  const rows =
    url.pathname === '/api/v1/circuits/circuit-types' ? CIRCUIT_TYPES.filter((t) => t.name.includes(search)) : [];
  const body = { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

function circuitTypeListRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(input instanceof Request ? input.url : String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/v1/circuits/circuit-types');
}

describe('main-app circuit types list search', { timeout: 15_000 }, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await CircuitTypesRoute.options.component?.preload?.();
  }, 60_000);

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    root.unmount();
    container.remove();
    vi.unstubAllGlobals();
  });

  function renderAt(path: string) {
    const rootRoute = createRootRoute();
    const circuitTypesRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/circuits/circuit-types',
      component: CircuitTypesRoute.options.component,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([circuitTypesRoute]),
      history: createMemoryHistory({ initialEntries: [path] }),
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root.render(
      <QueryClientProvider client={queryClient}>
        <tsr.ReactQueryProvider>
          <RouterProvider router={router} />
        </tsr.ReactQueryProvider>
      </QueryClientProvider>,
    );
  }

  it('sends the URL search term to the list endpoint and shows only the matching rows', async () => {
    renderAt('/circuits/circuit-types?search=type-a2');

    await vi.waitFor(() => expect(container.textContent).toContain('scn-260-type-a2'), { timeout: 12_000 });
    expect(circuitTypeListRequests().map((url) => url.searchParams.get('search'))).toEqual(['type-a2']);
    expect(container.textContent).not.toContain('scn-260-type-a1');
    expect(container.textContent).not.toContain('scn-260-type-b1');
  });

  it('narrows the rows to the term typed into the search box', async () => {
    renderAt('/circuits/circuit-types');
    await vi.waitFor(() => expect(container.textContent).toContain('scn-260-type-b1'), { timeout: 5000 });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search circuit types"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'type-a');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(
      () => {
        expect(container.textContent).not.toContain('scn-260-type-b1');
        expect(container.textContent).toContain('scn-260-type-a1');
        expect(container.textContent).toContain('scn-260-type-a2');
      },
      { timeout: 5000 },
    );
    expect(circuitTypeListRequests().map((url) => url.searchParams.get('search'))).toEqual([null, 'type-a']);
  });

  it('shows the empty state when the search term matches no circuit type', async () => {
    renderAt('/circuits/circuit-types?search=zzz-no-match-zzz');

    await vi.waitFor(() => expect(container.textContent).toContain('No circuit types found'), { timeout: 5000 });
    expect(container.textContent).not.toContain('scn-260-type-');
  });

  it('lists every circuit type without a search param when no term is set', async () => {
    renderAt('/circuits/circuit-types');

    await vi.waitFor(() => expect(container.textContent).toContain('scn-260-type-b1'), { timeout: 5000 });
    expect(circuitTypeListRequests().map((url) => url.searchParams.has('search'))).toEqual([false]);
    expect(container.textContent).toContain('scn-260-type-a1');
    expect(container.textContent).toContain('scn-260-type-a2');
  });
});
