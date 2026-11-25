// The route table of the plugin: its paths, the lazy about entry, and the overview loader on a query client with a
// stubbed fetch.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Route as OverviewRoute } from '../pages/overview';
import { routes } from '../routes';

const GREETINGS = [
  { id: '0b9f6f0e-3f1c-4a52-9a53-0d6d6f1f2a01', message: 'hello, world', createdAt: '2026-01-01T00:00:00.000Z' },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the hello-world route table', () => {
  it('holds the five paths', () => {
    expect(routes.map((entry) => entry.path).sort()).toEqual(['/', '/about', '/topics', '/topics/', '/topics/$topic']);
  });

  it('declares the about page as a lazy entry that loads the about route', async () => {
    const about = routes.find((entry) => entry.path === '/about');
    if (about?.kind !== 'lazy') throw new Error('the about entry is not lazy');

    const loaded = await about.load();

    expect(loaded.Route.path).toBe('/about');
    expect(loaded.Route.options.component).toBeTypeOf('function');
  });

  it('returns the greetings of the contract from the overview loader and keeps them in the query cache', async () => {
    const fetchStub = vi.fn(
      async () =>
        new Response(JSON.stringify(GREETINGS), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchStub);
    const queryClient = new QueryClient();
    const args = {
      params: {},
      context: { queryClient },
      location: { pathname: '/plugins/hello-world', search: {}, href: '/plugins/hello-world' },
    };

    expect(await OverviewRoute.options.loader?.(args)).toEqual(GREETINGS);
    expect(await OverviewRoute.options.loader?.(args)).toEqual(GREETINGS);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub).toHaveBeenCalledWith('/api/v1/plugins/hello-world/greetings', expect.anything());
  });
});
