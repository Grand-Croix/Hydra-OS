import type { AppSearchResult } from '@hydrahost/plugin-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PluginRegistry } from '../registry';

const registry: PluginRegistry = { slots: new Map(), routes: new Map(), publicRoutes: [] };

vi.mock('../plugin-registry-provider', () => ({ usePluginRegistry: () => registry }));

const { usePluginSearch } = await import('../use-plugin-search');

type Load = (query: string, options: { signal: AbortSignal }) => Promise<readonly unknown[]>;

function provide(pluginId: string, load: Load) {
  const entries = registry.slots.get('app-search') ?? [];
  registry.slots.set('app-search', [...entries, { pluginId, contribution: { load } }]);
}

function result(overrides: Partial<AppSearchResult> = {}): AppSearchResult {
  return { label: 'Rack A1', group: 'Racks', to: '/racks/a1', ...overrides };
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const consoleError = vi.spyOn(console, 'error');

beforeEach(() => {
  consoleError.mockImplementation(() => {});
});

afterEach(() => {
  registry.slots.clear();
  consoleError.mockReset();
});

describe('usePluginSearch', () => {
  it('does not call a provider for a query of one character', async () => {
    const load = vi.fn<Load>(async () => [result()]);
    provide('racks', load);

    const { result: search } = renderHook(() => usePluginSearch('r'), { wrapper });
    await Promise.resolve();

    expect(load).not.toHaveBeenCalled();
    expect(search.current).toEqual({ groups: [], failedPluginIds: [], isFetching: false });
  });

  it('groups the results of two providers by group name', async () => {
    provide('racks', async () => [result(), result({ label: 'Pod 1', group: 'Pods', to: '/pods/1' })]);
    provide('cages', async () => [result({ label: 'Rack B2', to: '/racks/b2' })]);

    const { result: search } = renderHook(() => usePluginSearch('ra'), { wrapper });

    await waitFor(() => expect(search.current.groups).toHaveLength(2));
    expect(
      search.current.groups.map(({ group, results }) => ({
        group,
        results: results.map(({ label, pluginId }) => `${pluginId}:${label}`),
      })),
    ).toEqual([
      { group: 'Racks', results: ['racks:Rack A1', 'cages:Rack B2'] },
      { group: 'Pods', results: ['racks:Pod 1'] },
    ]);
  });

  it('drops a result with no label and a result with an external link', async () => {
    provide('racks', async () => [
      result({ label: '' }),
      result({ label: 'External', to: 'https://example.com/racks' }),
      result({ label: 'Protocol relative', to: '//example.com/racks' }),
      { group: 'Racks', to: '/racks/none' },
      result({ label: 'Kept', description: 'Row 4' }),
    ]);

    const { result: search } = renderHook(() => usePluginSearch('ra'), { wrapper });

    await waitFor(() => expect(search.current.groups).toHaveLength(1));
    expect(search.current.groups[0]?.results.map(({ label }) => label)).toEqual(['Kept']);
  });

  it('reports a provider that rejects and keeps the results of the others', async () => {
    provide('broken', async () => {
      throw new Error('upstream down');
    });
    provide('racks', async () => [result()]);

    const { result: search } = renderHook(() => usePluginSearch('ra'), { wrapper });

    await waitFor(() => expect(search.current.failedPluginIds).toEqual(['broken']));
    await waitFor(() => expect(search.current.groups).toHaveLength(1));
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[0]).toContain('[plugin-host]');
    expect(consoleError.mock.calls[0]?.[0]).toContain('broken');
  });

  it('lists a plugin with two failing providers one time', async () => {
    const fail = async () => {
      throw new Error('upstream down');
    };
    provide('broken', fail);
    provide('broken', fail);
    provide('racks', async () => [result()]);

    const { result: search } = renderHook(() => usePluginSearch('ra'), { wrapper });

    await waitFor(() => expect(search.current.failedPluginIds).toEqual(['broken']));
    await waitFor(() => expect(search.current.groups).toHaveLength(1));
  });

  it('marks the search as fetching while the deferred query lags behind the query', () => {
    provide('racks', () => new Promise<never>(() => {}));
    const fetching: boolean[] = [];

    const { rerender } = renderHook(
      ({ query }) => {
        const search = usePluginSearch(query);
        fetching.push(search.isFetching);
        return search;
      },
      { wrapper, initialProps: { query: 'r' } },
    );
    fetching.length = 0;
    rerender({ query: 'ra' });

    expect(fetching[0]).toBe(true);
  });

  it('reports nothing for a provider that never settles, and marks the search as fetching', async () => {
    provide('slow', () => new Promise<never>(() => {}));

    const { result: search } = renderHook(() => usePluginSearch('ra'), { wrapper });

    await waitFor(() => expect(search.current.isFetching).toBe(true));
    expect(search.current.groups).toEqual([]);
    expect(search.current.failedPluginIds).toEqual([]);
  });

  it('passes an AbortSignal to the provider', async () => {
    const load = vi.fn<Load>(async () => []);
    provide('racks', load);

    renderHook(() => usePluginSearch('ra'), { wrapper });

    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenCalledWith('ra', { signal: expect.any(AbortSignal) });
  });
});
