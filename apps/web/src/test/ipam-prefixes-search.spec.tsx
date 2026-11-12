// Proves the IPAM prefixes list forwards its search term to GET /ipam/prefixes; the fetch stub filters on the
// request's own search param and answers the tag and option side-queries empty.
import type { PrefixDetail } from '@repo/api-client';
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
import { Route as PrefixesRoute } from '~/routes/_app/ipam/prefixes/index';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

// Under autoCodeSplitting the page is a lazy chunk; importing it here, outside any test timeout, keeps a
// slow chunk transform on a loaded runner from starving the first tests' waitFor.
await preloadRouteChunks(PrefixesRoute);

const ORG_ID = '7b0f7c1e-5d2a-4c39-9a51-0d6f2a4e8c11';

function prefix(n: number, cidr: string): PrefixDetail {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    prefix: cidr,
    status: 'ACTIVE',
    role: null,
    description: null,
    zoneId: null,
    organizationId: ORG_ID,
    vrfId: null,
    parentId: null,
    vlanId: null,
    gatewayIpId: null,
    vrrpVipId: null,
    associatedPrefixId: null,
    prefixRoleId: null,
    bondParameters: null,
    vrf: null,
    zone: null,
    vlan: null,
    prefixRole: null,
    parent: null,
    associatedPrefix: null,
    gatewayIp: null,
    vrrpVip: null,
    utilization: { used: 0, size: '254', percent: 0 },
    childCount: 0,
    ipRangeCount: 0,
    tags: [],
    createdAt: new Date('2026-10-27T23:10:01Z'),
    updatedAt: new Date('2026-10-27T23:10:01Z'),
    deletedAt: null,
  };
}

const PREFIXES = [prefix(1, '10.0.0.0/24'), prefix(2, '192.168.1.0/24'), prefix(3, '192.168.2.0/24')];

let heldSearch: Promise<void> | undefined;

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (heldSearch && url.searchParams.has('search')) await heldSearch;
  const search = url.searchParams.get('search') ?? '';
  const rows = url.pathname === '/api/v1/ipam/prefixes' ? PREFIXES.filter((p) => p.prefix.includes(search)) : [];
  const body =
    url.pathname === '/api/v1/tags/filter-options'
      ? []
      : { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

function prefixListRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(input instanceof Request ? input.url : String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/v1/ipam/prefixes');
}

describe('main-app IPAM prefixes list search', { timeout: 15_000 }, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await PrefixesRoute.options.component?.preload?.();
  }, 60_000);

  beforeEach(() => {
    fetchMock.mockClear();
    heldSearch = undefined;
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
    const prefixesRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/ipam/prefixes',
      component: PrefixesRoute.options.component,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([prefixesRoute]),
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
    renderAt('/ipam/prefixes?search=192.168.1');

    await vi.waitFor(() => expect(container.textContent).toContain('192.168.1.0/24'), { timeout: 12_000 });
    expect(prefixListRequests().map((url) => url.searchParams.get('search'))).toEqual(['192.168.1']);
    expect(container.textContent).not.toContain('10.0.0.0/24');
    expect(container.textContent).not.toContain('192.168.2.0/24');
  });

  it('narrows the rows to the term typed into the search box', async () => {
    renderAt('/ipam/prefixes');
    await vi.waitFor(() => expect(container.textContent).toContain('10.0.0.0/24'), { timeout: 5000 });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search prefixes"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '192.168');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(
      () => {
        expect(container.textContent).not.toContain('10.0.0.0/24');
        expect(container.textContent).toContain('192.168.1.0/24');
        expect(container.textContent).toContain('192.168.2.0/24');
      },
      { timeout: 5000 },
    );
    expect(prefixListRequests().map((url) => url.searchParams.get('search'))).toEqual([null, '192.168']);
  });

  it('keeps the previous rows visible while the narrowed fetch is in flight', async () => {
    let release = () => {};
    renderAt('/ipam/prefixes');
    await vi.waitFor(() => expect(container.textContent).toContain('10.0.0.0/24'), { timeout: 5000 });
    heldSearch = new Promise((resolve) => {
      release = resolve;
    });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search prefixes"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '192.168.1');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(
      () => expect(prefixListRequests().map((url) => url.searchParams.get('search'))).toContain('192.168.1'),
      {
        timeout: 5000,
      },
    );
    expect(container.textContent).toContain('10.0.0.0/24');
    expect(container.textContent).toContain('192.168.2.0/24');

    release();
    await vi.waitFor(() => expect(container.textContent).not.toContain('10.0.0.0/24'), { timeout: 5000 });
    expect(container.textContent).toContain('192.168.1.0/24');
    expect(container.textContent).not.toContain('192.168.2.0/24');
  });

  it('shows the empty state when the search term matches no prefix', async () => {
    renderAt('/ipam/prefixes?search=zzznoprefix999');

    await vi.waitFor(() => expect(container.textContent).toContain('No prefixes found'), { timeout: 5000 });
    expect(container.textContent).not.toContain('/24');
  });

  it('lists every prefix without a search param when no term is set', async () => {
    renderAt('/ipam/prefixes');

    await vi.waitFor(() => expect(container.textContent).toContain('10.0.0.0/24'), { timeout: 5000 });
    expect(prefixListRequests().map((url) => url.searchParams.has('search'))).toEqual([false]);
    expect(container.textContent).toContain('192.168.1.0/24');
    expect(container.textContent).toContain('192.168.2.0/24');
  });
});
