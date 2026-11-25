// The plugin "acme" with a route table, and a hub-shaped router for it: a root with the query client, the pathless
// app layout with a breadcrumb reader, and the plugin splat below it.
import { createPluginLinks, createPluginRoutes } from '@hydrahost/plugin-sdk/router';
import { getErrorMessage, isRecord } from '@repo/utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  RouterProvider,
  useMatches,
  type AnyRoute,
  type AnyRouter,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { vi } from 'vitest';

export const PLUGIN_ID = 'acme';
export const MOUNT = '/plugins/acme';
export const HISTORY_PERMISSION = { resource: 'acme-item', action: 'audit' };
export const EDIT_PERMISSION = { resource: 'acme-item', action: 'update' };

type AcmePath = '/items' | '/items/$itemId' | '/items/$itemId/edit' | '/items/$itemId/history' | '/old/$';

const { definePluginRoute, lazyPluginRoute, defineRoutes } = createPluginRoutes(PLUGIN_ID);
const { Link, redirect, pluginHref } = createPluginLinks<AcmePath>(PLUGIN_ID);

interface Item {
  id: string;
  name: string;
}

const ITEMS: readonly Item[] = [
  { id: '1', name: 'Anvil' },
  { id: '2', name: 'Rocket' },
  { id: 'locked', name: 'Safe' },
];

export const mounts: Record<string, number> = {};
export const renders: string[] = [];
export const itemGate: { wait: Promise<void> | undefined } = { wait: undefined };
export const fetchItem = vi.fn(async (id: string): Promise<Item | null> => {
  await itemGate.wait;
  if (id === 'broken') throw new Error('the item store is down');
  return ITEMS.find((item) => item.id === id) ?? null;
});
export const historyLoader = vi.fn(async () => ['created', 'renamed']);
export const loadHistory = vi.fn(async () => ({ Route: HistoryRoute }));

export function resetFixture(): void {
  for (const key of Object.keys(mounts)) delete mounts[key];
  renders.length = 0;
  itemGate.wait = undefined;
  fetchItem.mockClear();
  historyLoader.mockClear();
  loadHistory.mockClear();
}

function useMountCounter(name: string): void {
  useEffect(() => {
    mounts[name] = (mounts[name] ?? 0) + 1;
  }, [name]);
}

const ItemsRoute = definePluginRoute('/items/')({
  staticData: { breadcrumb: 'Items' },
  validateSearch: (search) => {
    const page = Number(search.page);
    return { page: Number.isInteger(page) && page > 0 ? page : undefined };
  },
  component: ItemsPage,
});

function ItemsPage() {
  useMountCounter('ItemsPage');
  const { page } = ItemsRoute.useSearch();
  const navigate = ItemsRoute.useNavigate();

  return (
    <div>
      <h1>Items</h1>
      <p data-testid="items-search">page:{page ?? 'none'}</p>
      <button onClick={() => navigate({ search: (prev) => ({ ...prev, page: (page ?? 1) + 1 }) })}>Next page</button>
      {ITEMS.map((item) => (
        <Link key={item.id} to="/items/$itemId" params={{ itemId: item.id }}>
          {item.name}
        </Link>
      ))}
    </div>
  );
}

const ItemRoute = definePluginRoute('/items/$itemId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Item') },
  loader: async ({ context: { queryClient }, params }) => {
    if (params.itemId === 'stale') throw redirect({ to: '/items/$itemId', params: { itemId: '1' }, replace: true });
    const item = await queryClient.fetchQuery({
      queryKey: ['acme-item', params.itemId],
      queryFn: () => fetchItem(params.itemId),
    });
    if (!item) throw notFound();
    return item;
  },
  component: ItemLayout,
  pendingComponent: () => <p>Loading item</p>,
  errorComponent: ({ error }) => <p>Item failed: {getErrorMessage(error)}</p>,
  notFoundComponent: ItemNotFound,
});

function ItemNotFound() {
  const { itemId } = ItemRoute.useParams();
  return <p>Item {itemId} was not found.</p>;
}

function ItemLayout() {
  useMountCounter('ItemLayout');
  const { itemId } = ItemRoute.useParams();
  const item = ItemRoute.useLoaderData();
  renders.push(`ItemLayout:${item.name}`);

  return (
    <div>
      <h1>{item.name}</h1>
      <Link to="/items">Back to items</Link>
      <Link to="/items/$itemId/edit" params={{ itemId }}>
        Edit item
      </Link>
      <Link to="/items/$itemId/history" params={{ itemId }}>
        History
      </Link>
      <Outlet />
    </div>
  );
}

const ItemOverviewRoute = definePluginRoute('/items/$itemId/')({ component: ItemOverview });

function ItemOverview() {
  useMountCounter('ItemOverview');
  return <p>Overview of {ItemRoute.useLoaderData().name}</p>;
}

const ItemEditRoute = definePluginRoute('/items/$itemId/edit')({
  staticData: { breadcrumb: 'Edit' },
  requiredPermission: EDIT_PERMISSION,
  beforeLoad: ({ params }) => {
    if (params.itemId === 'locked') throw redirect({ to: '/items/$itemId', params: { itemId: params.itemId } });
  },
  component: ItemEdit,
});

function ItemEdit() {
  useMountCounter('ItemEdit');
  return <p>Edit item {ItemEditRoute.useParams().itemId}</p>;
}

const HistoryRoute = definePluginRoute('/items/$itemId/history')({
  loader: historyLoader,
  component: ItemHistory,
});

function ItemHistory() {
  useMountCounter('ItemHistory');
  const { itemId } = HistoryRoute.useParams();
  return (
    <p>
      History of item {itemId}: {HistoryRoute.useLoaderData().join(', ')}
    </p>
  );
}

const OldSplatRoute = definePluginRoute('/old/$')({
  beforeLoad: ({ params }) => {
    throw redirect({ href: pluginHref(`/items/${params._splat ?? ''}`), replace: true });
  },
});

export const routes = defineRoutes([
  ItemsRoute,
  ItemRoute,
  ItemOverviewRoute,
  ItemEditRoute,
  lazyPluginRoute('/items/$itemId/history', loadHistory, {
    staticData: { breadcrumb: 'History' },
    requiredPermission: HISTORY_PERMISSION,
  }),
  OldSplatRoute,
]);

function Breadcrumbs() {
  const crumbs = useMatches().flatMap((match) => {
    const breadcrumb = match.staticData?.breadcrumb;
    if (!breadcrumb) return [];
    const value = typeof breadcrumb === 'function' ? breadcrumb(match.loaderData) : breadcrumb;
    const labels = typeof value === 'string' ? [value] : value.map((item) => item.label);
    return labels.map((label) => ({ id: `${match.id}:${label}`, label }));
  });
  return (
    <nav aria-label="breadcrumb">
      {crumbs.map((crumb) => (
        <span key={crumb.id}>{crumb.label}</span>
      ))}
    </nav>
  );
}

function AppLayout() {
  return (
    <div>
      <Breadcrumbs />
      <Outlet />
    </div>
  );
}

export interface Host {
  routeTree: AnyRoute;
  appRoute: AnyRoute;
  splatRoute: AnyRoute;
}

export function createHost(Splat: () => ReactNode = () => <p>splat page</p>): Host {
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Outlet });
  const appRoute = createRoute({ getParentRoute: () => rootRoute, id: '_app', component: AppLayout });
  const splatRoute = createRoute({ getParentRoute: () => appRoute, path: 'plugins/$pluginId/$', component: Splat });
  appRoute.addChildren([splatRoute]);
  rootRoute.addChildren([appRoute]);
  return { routeTree: rootRoute, appRoute, splatRoute };
}

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
}

export function createHostRouter(host: Host, path: string, queryClient: QueryClient): AnyRouter {
  return createRouter({
    routeTree: host.routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient },
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
  });
}

export function renderRouter(router: AnyRouter, queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
