import { type contract } from '@repo/api-client';
import { type ClientInferResponseBody } from '@ts-rest/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const plugins = vi.hoisted(() => ({
  bundled: vi.fn(async () => ({ rootRoute: { component: () => null, label: 'Bundled Thing' } })),
  kindless: vi.fn(async () => ({ rootRoute: { component: () => null, label: 'Kindless Thing' } })),
}));

const enabledPlugins = vi.hoisted(
  () =>
    ({
      pluginIds: ['bundled-thing', 'kindless-thing'],
      frontendKinds: { 'bundled-thing': 'bundled' },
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
    { plugin: { id: 'bundled-thing', version: '0.0.0', frontend: plugins.bundled } },
    { plugin: { id: 'kindless-thing', version: '0.0.0', frontend: plugins.kindless } },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;

describe('loadPluginRegistry frontend kinds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads a bundled frontend for an enabled plugin', async () => {
    const registry = await loadPluginRegistry(noCorePath);

    expect(plugins.bundled).toHaveBeenCalledOnce();
    expect(registry.routes.get('bundled-thing')?.route.label).toBe('Bundled Thing');
  });

  it('skips an enabled plugin the server reports no frontend kind for', async () => {
    const registry = await loadPluginRegistry(noCorePath);

    expect(plugins.kindless).not.toHaveBeenCalled();
    expect(registry.routes.has('kindless-thing')).toBe(false);
  });
});
