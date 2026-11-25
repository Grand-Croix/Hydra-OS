// @vitest-environment jsdom
// The route hooks and the links of @hydrahost/plugin-sdk/router on a memory router that mounts one plugin table below
// /plugins/acme, as the host does.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type AnyRouter,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPluginLinks, createPluginRoutes } from '../router';

window.scrollTo = vi.fn();

type AcmePath = '/' | '/a/$id' | '/files/$' | '/old' | '/stray';

const { definePluginRoute } = createPluginRoutes('acme');
const links = createPluginLinks<AcmePath>('acme');

const loadItem = ({ params }: { params: { id: string } }) => `item ${params.id}`;

const HomeRoute = definePluginRoute('/')({ component: Home });
const ItemRoute = definePluginRoute('/a/$id')({
  validateSearch: (search) => ({ tab: typeof search.tab === 'string' ? search.tab : 'info' }),
  loader: loadItem,
  component: ItemLayout,
});
const ItemIndexRoute = definePluginRoute('/a/$id/')({ component: ItemIndex });
const FilesRoute = definePluginRoute('/files/$')({ component: Files });

function Home(): ReactNode {
  return createElement(links.Link, { to: '/a/$id', params: { id: '7' }, search: { tab: 'keys' } }, 'Item 7');
}

function ItemLayout(): ReactNode {
  const { id } = ItemRoute.useParams();
  const { tab } = ItemRoute.useSearch();
  const navigate = ItemRoute.useNavigate();
  return createElement(
    'div',
    null,
    createElement('h1', null, `${ItemRoute.useLoaderData()} (${id}) on ${tab}`),
    createElement('button', { onClick: () => void navigate({ search: { tab: 'keys' } }) }, 'Keys'),
    createElement(links.Link, { to: '/files/$', params: { _splat: 'a/b' } }, 'Files'),
    createElement(links.Link, { to: '/' }, 'Home'),
    createElement(Outlet),
  );
}

function ItemIndex(): ReactNode {
  return createElement('p', null, `index of ${ItemIndexRoute.useParams().id}`);
}

function Files(): ReactNode {
  return createElement('p', null, `file ${FilesRoute.useParams()._splat}`);
}

function Stray(): ReactNode {
  return createElement('p', null, ItemRoute.useParams().id);
}

function start(href: string): AnyRouter {
  const rootRoute = createRootRoute({ component: Outlet });
  const mount = createRoute({ getParentRoute: () => rootRoute, path: 'plugins/acme' });
  const item = createRoute({
    getParentRoute: () => mount,
    path: 'a/$id',
    validateSearch: ItemRoute.options.validateSearch,
    loader: ({ params }) => loadItem({ params }),
    component: ItemRoute.options.component,
  });
  const children = [
    createRoute({ getParentRoute: () => mount, path: '/', component: HomeRoute.options.component }),
    item.addChildren([
      createRoute({ getParentRoute: () => item, path: '/', component: ItemIndexRoute.options.component }),
    ]),
    createRoute({ getParentRoute: () => mount, path: 'files/$', component: FilesRoute.options.component }),
    createRoute({
      getParentRoute: () => mount,
      path: 'old',
      beforeLoad: () => {
        throw links.redirect({ to: '/a/$id', params: { id: '1' }, replace: true });
      },
    }),
    createRoute({
      getParentRoute: () => mount,
      path: 'stray',
      component: Stray,
      errorComponent: ({ error }) => createElement('p', null, error.message),
    }),
  ];
  const router = createRouter({
    routeTree: rootRoute.addChildren([mount.addChildren(children)]),
    history: createMemoryHistory({ initialEntries: [href] }),
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
  });
  render(createElement(RouterProvider, { router }));
  return router;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the hooks of a route handle', () => {
  it('give a page the params, the validated search and the loader data of its route', async () => {
    start('/plugins/acme/a/7?tab=keys');

    expect(await screen.findByRole('heading', { name: 'item 7 (7) on keys' })).toBeDefined();
    expect(screen.getByText('index of 7')).toBeDefined();
  });

  it('give the default of validateSearch for a search that the location does not hold', async () => {
    start('/plugins/acme/a/7');

    expect(await screen.findByRole('heading', { name: 'item 7 (7) on info' })).toBeDefined();
  });

  it('give the rest of the path as the _splat of a $ route', async () => {
    start('/plugins/acme/files/a/b');

    expect(await screen.findByText('file a/b')).toBeDefined();
  });

  it('throw when the route of the handle is not active', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    start('/plugins/acme/stray');

    expect(await screen.findByText('plugin route "/plugins/acme/a/$id" is not active')).toBeDefined();
  });

  it('change the search and stay on the route with useNavigate', async () => {
    const router = start('/plugins/acme/a/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Keys' }));

    expect(await screen.findByRole('heading', { name: 'item 7 (7) on keys' })).toBeDefined();
    expect(router.state.location.href).toBe('/plugins/acme/a/7?tab=keys');
  });
});

describe('the links of a plugin', () => {
  it('render each target below the plugin mount', async () => {
    start('/plugins/acme/a/7');

    expect((await screen.findByRole('link', { name: 'Files' })).getAttribute('href')).toBe('/plugins/acme/files/a/b');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/plugins/acme');
  });

  it('open the target with its params and its search', async () => {
    const router = start('/plugins/acme');
    fireEvent.click(await screen.findByRole('link', { name: 'Item 7' }));

    expect(await screen.findByRole('heading', { name: 'item 7 (7) on keys' })).toBeDefined();
    expect(router.state.location.href).toBe('/plugins/acme/a/7?tab=keys');
  });

  it('redirect to a target below the plugin mount', async () => {
    const router = start('/plugins/acme/old');

    expect(await screen.findByRole('heading', { name: 'item 1 (1) on info' })).toBeDefined();
    await waitFor(() => expect(router.state.location.pathname).toBe('/plugins/acme/a/1'));
  });
});
