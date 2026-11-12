// Proves the IPAM roles list forwards its search term to GET /ipam/roles; the fetch stub filters on the
// request's own search param and answers every other request with an empty page.
import type { IpamPrefixVlanRole } from '@repo/api-client';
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
import { Route as IpamRolesRoute } from '~/routes/_app/ipam/roles/index';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

// Under autoCodeSplitting the page is a lazy chunk; importing it here, outside any test timeout, keeps a
// slow chunk transform on a loaded runner from starving the first tests' waitFor.
await preloadRouteChunks(IpamRolesRoute);

function role(n: number, name: string, slug: string): IpamPrefixVlanRole {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    slug,
    weight: 1000,
    description: null,
    prefixCount: 0,
    ipRangeCount: 0,
    createdAt: new Date('2026-10-27T23:18:04Z'),
    updatedAt: new Date('2026-10-27T23:18:04Z'),
  };
}

const ROLES = [
  role(1, 'actest203 Tester Alpha', 'actest203-alpha'),
  role(2, 'actest203 Tester Beta', 'actest203-beta'),
  role(3, 'actest203 Gamma', 'actest203-gamma'),
];

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const search = (url.searchParams.get('search') ?? '').toLowerCase();
  const rows = url.pathname === '/api/v1/ipam/roles' ? ROLES.filter((r) => r.name.toLowerCase().includes(search)) : [];
  const body = { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

function roleListRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(input instanceof Request ? input.url : String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/v1/ipam/roles');
}

describe('main-app IPAM roles list search', { timeout: 15_000 }, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await IpamRolesRoute.options.component?.preload?.();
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
    const rolesRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/ipam/roles',
      component: IpamRolesRoute.options.component,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([rolesRoute]),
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
    renderAt('/ipam/roles?search=alpha');

    await vi.waitFor(() => expect(container.textContent).toContain('actest203 Tester Alpha'), { timeout: 12_000 });
    expect(roleListRequests().map((url) => url.searchParams.get('search'))).toEqual(['alpha']);
    expect(container.textContent).not.toContain('actest203 Tester Beta');
    expect(container.textContent).not.toContain('actest203 Gamma');
  });

  it('narrows the rows to the term typed into the search box', async () => {
    renderAt('/ipam/roles');
    await vi.waitFor(() => expect(container.textContent).toContain('actest203 Gamma'), { timeout: 5000 });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search IPAM roles"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Tester');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(
      () => {
        expect(container.textContent).not.toContain('actest203 Gamma');
        expect(container.textContent).toContain('actest203 Tester Alpha');
        expect(container.textContent).toContain('actest203 Tester Beta');
      },
      { timeout: 5000 },
    );
    expect(roleListRequests().map((url) => url.searchParams.get('search'))).toEqual([null, 'Tester']);
  });

  it('shows the empty state when the search term matches no role', async () => {
    renderAt('/ipam/roles?search=zzz-no-match');

    await vi.waitFor(() => expect(container.textContent).toContain('No IPAM roles found'), { timeout: 5000 });
    expect(container.textContent).not.toContain('actest203');
  });

  it('lists every role without a search param when no term is set', async () => {
    renderAt('/ipam/roles');

    await vi.waitFor(() => expect(container.textContent).toContain('actest203 Gamma'), { timeout: 5000 });
    expect(roleListRequests().map((url) => url.searchParams.has('search'))).toEqual([false]);
    expect(container.textContent).toContain('actest203 Tester Alpha');
    expect(container.textContent).toContain('actest203 Tester Beta');
  });
});
