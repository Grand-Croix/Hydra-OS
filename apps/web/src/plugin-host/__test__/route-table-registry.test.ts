import { type contract } from '@repo/api-client';
import { type ClientInferResponseBody } from '@ts-rest/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

const plugins = vi.hoisted(() => ({
  tabled: vi.fn(async () => ({
    rootRoute: { component: () => null, label: 'Tabled' },
    routes: [{ path: 'users/$userId', component: () => null }],
  })),
  orphan: vi.fn(async () => ({ routes: [{ path: '', component: () => null }] })),
  publicTabled: vi.fn(async () => ({ publicRoutes: [], routes: [{ path: '', component: () => null }] })),
}));

const enabledPlugins = vi.hoisted(
  () =>
    ({
      pluginIds: ['tabled', 'orphan', 'publicTabled'],
      frontendKinds: { tabled: 'bundled', orphan: 'bundled', publicTabled: 'bundled' },
    }) satisfies ClientInferResponseBody<typeof contract.getEnabledPlugins, 200>,
);

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({ status: 200, body: enabledPlugins }),
    getPluginHostContext: async () => ({ status: 200, body: { isInstanceOperator: false } }),
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [
    { plugin: { id: 'tabled', version: '0.0.0', frontend: plugins.tabled } },
    { plugin: { id: 'orphan', version: '0.0.0', frontend: plugins.orphan } },
    { plugin: { id: 'publicTabled', version: '0.0.0', frontend: plugins.publicTabled } },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loadPluginRegistry declared route tables', () => {
  it('keeps the declared table beside the root route', async () => {
    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.routes.get('tabled')?.table.map((route) => route.path)).toEqual(['users/$userId']);
  });

  it('ignores a table that has no root route, and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.routes.has('orphan')).toBe(false);
    expect(error).toHaveBeenCalledWith(
      '[plugin-host] plugin "orphan" declares routes without a rootRoute; routes ignored',
    );
  });

  it('ignores a table beside public routes, and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.routes.has('publicTabled')).toBe(false);
    expect(error).toHaveBeenCalledWith(
      '[plugin-host] plugin "publicTabled" declares routes with publicRoutes; routes ignored',
    );
  });
});
