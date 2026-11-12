// Proves the circuit providers list forwards its search term to GET /circuits/providers; the fetch stub filters on the
// request's own search param and answers every other request with an empty page.
import type { Provider } from '@repo/api-client';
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
import { Route as ProvidersRoute } from '~/routes/_app/circuits/providers/index';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

// Under autoCodeSplitting the page is a lazy chunk; importing it here, outside any test timeout, keeps a
// slow chunk transform on a loaded runner from starving the first tests' waitFor.
await preloadRouteChunks(ProvidersRoute);

function provider(n: number, name: string): Provider {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    slug: name,
    description: null,
    comments: null,
    circuitCount: 0,
    networkCount: 0,
    createdAt: new Date('2026-10-28T01:41:45Z'),
    updatedAt: new Date('2026-10-28T01:41:45Z'),
  };
}

const PROVIDERS = [provider(1, 'scn-257-prov-a1'), provider(2, 'scn-257-prov-a2'), provider(3, 'scn-257-prov-b1')];

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const search = url.searchParams.get('search') ?? '';
  const rows = url.pathname === '/api/v1/circuits/providers' ? PROVIDERS.filter((p) => p.name.includes(search)) : [];
  const body = { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

function providerListRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(input instanceof Request ? input.url : String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/v1/circuits/providers');
}

describe('main-app circuits providers list search', { timeout: 15_000 }, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await ProvidersRoute.options.component?.preload?.();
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
    const providersRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/circuits/providers',
      component: ProvidersRoute.options.component,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([providersRoute]),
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
    renderAt('/circuits/providers?search=prov-a2');

    await vi.waitFor(() => expect(container.textContent).toContain('scn-257-prov-a2'), { timeout: 12_000 });
    expect(providerListRequests().map((url) => url.searchParams.get('search'))).toEqual(['prov-a2']);
    expect(container.textContent).not.toContain('scn-257-prov-a1');
    expect(container.textContent).not.toContain('scn-257-prov-b1');
  });

  it('narrows the rows to the term typed into the search box', async () => {
    renderAt('/circuits/providers');
    await vi.waitFor(() => expect(container.textContent).toContain('scn-257-prov-b1'), { timeout: 5000 });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search providers"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'prov-a');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(
      () => {
        expect(container.textContent).not.toContain('scn-257-prov-b1');
        expect(container.textContent).toContain('scn-257-prov-a1');
        expect(container.textContent).toContain('scn-257-prov-a2');
      },
      { timeout: 5000 },
    );
    expect(providerListRequests().map((url) => url.searchParams.get('search'))).toEqual([null, 'prov-a']);
  });

  it('shows the empty state when the search term matches no provider', async () => {
    renderAt('/circuits/providers?search=zzznomatchxyz');

    await vi.waitFor(() => expect(container.textContent).toContain('No providers found'), { timeout: 5000 });
    expect(container.textContent).not.toContain('scn-257-prov-');
  });

  it('lists every provider without a search param when no term is set', async () => {
    renderAt('/circuits/providers');

    await vi.waitFor(() => expect(container.textContent).toContain('scn-257-prov-b1'), { timeout: 5000 });
    expect(providerListRequests().map((url) => url.searchParams.has('search'))).toEqual([false]);
    expect(container.textContent).toContain('scn-257-prov-a1');
    expect(container.textContent).toContain('scn-257-prov-a2');
  });
});
