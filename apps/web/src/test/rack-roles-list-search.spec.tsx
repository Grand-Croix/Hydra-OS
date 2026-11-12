// Proves the rack roles list forwards its search term to GET /dcim/rack-roles; the fetch stub filters on the
// request's own search param and answers every other request with an empty page.
import type { DcimRackRole } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tsr } from '~/lib/api';
import { Route as RackRolesRoute } from '~/routes/_app/dcim/rack-roles/index';
import { preloadRouteChunks } from '~/test/preload-route-chunks';

// Under autoCodeSplitting the page is a lazy chunk; importing it here, outside any test timeout, keeps a
// slow chunk transform on a loaded runner from starving the first tests' waitFor.
await preloadRouteChunks(RackRolesRoute);

const ROLES: DcimRackRole[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'actest-role-alpha',
    slug: 'actest-slug-alpha',
    color: '#3b82f6',
    description: null,
    rackCount: 0,
    createdAt: new Date('2026-10-27T22:18:42Z'),
    updatedAt: new Date('2026-10-27T22:18:42Z'),
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'actest-role-beta',
    slug: 'actest-slug-beta',
    color: null,
    description: null,
    rackCount: 0,
    createdAt: new Date('2026-10-27T22:18:42Z'),
    updatedAt: new Date('2026-10-27T22:18:42Z'),
  },
];

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const search = url.searchParams.get('search') ?? '';
  const rows = url.pathname === '/api/v1/dcim/rack-roles' ? ROLES.filter((role) => role.name.includes(search)) : [];
  const body = { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

function rackRoleListRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(input instanceof Request ? input.url : String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/v1/dcim/rack-roles');
}

let container: HTMLDivElement;
let root: Root;

function renderRackRolesAt(url: string) {
  const component = RackRolesRoute.options.component;
  if (!component) throw new Error('rack roles route has no component');
  const rootRoute = createRootRoute({ component: Outlet });
  const listRoute = createRoute({ getParentRoute: () => rootRoute, path: '/dcim/rack-roles', component });
  const router = createRouter({
    routeTree: rootRoute.addChildren([listRoute]),
    history: createMemoryHistory({ initialEntries: [url] }),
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

describe('rack roles list search', { timeout: 20_000 }, () => {
  beforeAll(async () => {
    await RackRolesRoute.options.component?.preload?.();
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

  it('sends the URL search term to the list endpoint and shows only the matching rows', async () => {
    renderRackRolesAt('/dcim/rack-roles?search=beta');

    await vi.waitFor(() => expect(container.textContent).toContain('actest-role-beta'), { timeout: 12_000 });
    expect(rackRoleListRequests().map((url) => url.searchParams.get('search'))).toEqual(['beta']);
    expect(container.textContent).not.toContain('actest-role-alpha');
  });

  it('narrows the rows to the term typed into the search box', async () => {
    renderRackRolesAt('/dcim/rack-roles');
    await vi.waitFor(() => expect(container.textContent).toContain('actest-role-alpha'), { timeout: 5000 });

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search rack roles"]');
    if (!input) throw new Error('search input not rendered');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'beta');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(() => expect(container.textContent).not.toContain('actest-role-alpha'), { timeout: 5000 });
    expect(container.textContent).toContain('actest-role-beta');
    expect(rackRoleListRequests().map((url) => url.searchParams.get('search'))).toEqual([null, 'beta']);
  });

  it('shows the empty state when the search term matches no rack role', async () => {
    renderRackRolesAt('/dcim/rack-roles?search=zzz-no-such-role');

    await vi.waitFor(() => expect(container.textContent).toContain('No rack roles found'), { timeout: 5000 });
    expect(rackRoleListRequests().map((url) => url.searchParams.get('search'))).toEqual(['zzz-no-such-role']);
    expect(container.textContent).not.toContain('actest-role-');
  });

  it('lists every rack role without a search param when no term is set', async () => {
    renderRackRolesAt('/dcim/rack-roles');

    await vi.waitFor(() => expect(container.textContent).toContain('actest-role-alpha'), { timeout: 5000 });
    expect(rackRoleListRequests().map((url) => url.searchParams.has('search'))).toEqual([false]);
    expect(container.textContent).toContain('actest-role-beta');
  });
});
