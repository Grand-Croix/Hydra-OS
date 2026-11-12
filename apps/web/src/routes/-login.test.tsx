import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { Route as LoginRoute } from './login';

const rootRoute = createRootRoute({ component: Outlet });
Object.assign(LoginRoute.options, { id: '/login', path: '/login', getParentRoute: () => rootRoute });
const authLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/auth/login',
  validateSearch: z.object({ redirect: z.string().optional() }),
});
const routeTree = rootRoute.addChildren([LoginRoute, authLoginRoute]);

async function loadAt(path: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  return router.state.location;
}

describe('bare /login', () => {
  it('redirects /login to /auth/login keeping the redirect param', async () => {
    const location = await loadAt('/login?redirect=/servers');

    expect(location.pathname).toBe('/auth/login');
    expect(location.search).toEqual({ redirect: '/servers' });
  });

  it('drops an unsafe redirect param', async () => {
    const location = await loadAt('/login?redirect=//evil.example');

    expect(location.pathname).toBe('/auth/login');
    expect(location.search).toEqual({});
  });
});
