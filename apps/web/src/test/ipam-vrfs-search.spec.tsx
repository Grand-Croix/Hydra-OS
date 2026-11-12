// Proves the VRFs list forwards its search term to GET /ipam/vrfs; the fetch stub filters on the
// request's own search param and answers the tag and option side-queries empty.
import type { Vrf } from '@repo/api-client';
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
import { Route as VrfsRoute } from '~/routes/_app/ipam/vrfs/index';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

// Under autoCodeSplitting the page is a lazy chunk; importing it here, outside any test timeout, keeps a
// slow chunk transform on a loaded runner from starving the first tests' waitFor.
await preloadRouteChunks(VrfsRoute);

const ORG_ID = '7b0f7c1e-5d2a-4c39-9a51-0d6f2a4e8c11';

function vrf(n: number, name: string): Vrf {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    rd: `65000:${n}`,
    description: null,
    organizationId: ORG_ID,
    organization: { id: ORG_ID, name: 'Acme' },
    zoneId: null,
    zone: null,
    prefixCount: 0,
    vlanCount: 0,
    ipAddressCount: 0,
    ipRangeCount: 0,
    tags: [],
    createdAt: new Date('2026-10-27T23:17:03Z'),
    updatedAt: new Date('2026-10-27T23:17:03Z'),
    deletedAt: null,
  };
}

const VRFS = [vrf(1, 'scn-194-vrf-a1'), vrf(2, 'scn-194-vrf-a2'), vrf(3, 'scn-194-vrf-b1')];

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const search = url.searchParams.get('search') ?? '';
  const rows = url.pathname === '/api/v1/ipam/vrfs' ? VRFS.filter((v) => v.name.includes(search)) : [];
  const body =
    url.pathname === '/api/v1/tags/filter-options'
      ? []
      : { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

function vrfListRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(input instanceof Request ? input.url : String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/v1/ipam/vrfs');
}

describe('main-app IPAM VRFs list search', { timeout: 15_000 }, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await VrfsRoute.options.component?.preload?.();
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
    const vrfsRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/ipam/vrfs',
      component: VrfsRoute.options.component,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([vrfsRoute]),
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
    renderAt('/ipam/vrfs?search=vrf-a2');

    await vi.waitFor(() => expect(container.textContent).toContain('scn-194-vrf-a2'), { timeout: 12_000 });
    expect(vrfListRequests().map((url) => url.searchParams.get('search'))).toEqual(['vrf-a2']);
    expect(container.textContent).not.toContain('scn-194-vrf-a1');
    expect(container.textContent).not.toContain('scn-194-vrf-b1');
  });

  it('narrows the rows to the term typed into the search box', async () => {
    renderAt('/ipam/vrfs');
    await vi.waitFor(() => expect(container.textContent).toContain('scn-194-vrf-b1'), { timeout: 5000 });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search VRFs"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'vrf-a');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(
      () => {
        expect(container.textContent).not.toContain('scn-194-vrf-b1');
        expect(container.textContent).toContain('scn-194-vrf-a1');
        expect(container.textContent).toContain('scn-194-vrf-a2');
      },
      { timeout: 5000 },
    );
    expect(vrfListRequests().map((url) => url.searchParams.get('search'))).toEqual([null, 'vrf-a']);
  });

  it('shows the empty state when the search term matches no VRF', async () => {
    renderAt('/ipam/vrfs?search=zzz-no-match');

    await vi.waitFor(() => expect(container.textContent).toContain('No VRFs found'), { timeout: 5000 });
    expect(container.textContent).not.toContain('scn-194-vrf-');
  });

  it('lists every VRF without a search param when no term is set', async () => {
    renderAt('/ipam/vrfs');

    await vi.waitFor(() => expect(container.textContent).toContain('scn-194-vrf-b1'), { timeout: 5000 });
    expect(vrfListRequests().map((url) => url.searchParams.has('search'))).toEqual([false]);
    expect(container.textContent).toContain('scn-194-vrf-a1');
    expect(container.textContent).toContain('scn-194-vrf-a2');
  });
});
