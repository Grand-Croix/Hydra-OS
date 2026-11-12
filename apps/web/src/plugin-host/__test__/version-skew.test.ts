import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface HubPlugin {
  id: string;
  version: string;
  operatorOnly: boolean;
}

const hub = vi.hoisted(() => {
  const state: { plugins: HubPlugin[] | undefined } = { plugins: undefined };
  return state;
});

const frontends = vi.hoisted(() => ({
  current: vi.fn(async () => ({ rootRoute: { component: () => null, label: 'Current Thing' } })),
  stale: vi.fn(async () => ({ rootRoute: { component: () => null, label: 'Stale Thing' } })),
}));

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({
      status: 200,
      body: {
        pluginIds: ['current-thing', 'stale-thing'],
        frontendKinds: { 'current-thing': 'bundled', 'stale-thing': 'bundled' },
        ...(hub.plugins === undefined ? {} : { plugins: hub.plugins }),
      },
    }),
    getPluginHostContext: async () => ({ status: 200, body: { isInstanceOperator: false } }),
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [
    { plugin: { id: 'current-thing', version: '2.0.0', frontend: frontends.current } },
    { plugin: { id: 'stale-thing', version: '1.0.0', frontend: frontends.stale } },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;
const SKEW_LINE =
  '[plugin-host] plugin "stale-thing" frontend 1.0.0 does not match hub 2.0.0; not loaded until the page reloads';

describe('loadPluginRegistry version skew', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hub.plugins = [
      { id: 'current-thing', version: '2.0.0', operatorOnly: false },
      { id: 'stale-thing', version: '2.0.0', operatorOnly: false },
    ];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops a frontend whose version differs from the hub and logs the skew once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(frontends.stale).not.toHaveBeenCalled();
    expect(registry.routes.has('stale-thing')).toBe(false);
    expect(registry.routes.get('current-thing')?.route.label).toBe('Current Thing');
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(SKEW_LINE);
  });

  it('loads every frontend from a hub that sends no plugin versions', async () => {
    hub.plugins = undefined;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.routes.get('stale-thing')?.route.label).toBe('Stale Thing');
    expect(registry.routes.get('current-thing')?.route.label).toBe('Current Thing');
    expect(warn).not.toHaveBeenCalled();
  });

  it('loads a frontend that the hub lists no version for', async () => {
    hub.plugins = [{ id: 'current-thing', version: '2.0.0', operatorOnly: false }];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.routes.get('stale-thing')?.route.label).toBe('Stale Thing');
    expect(warn).not.toHaveBeenCalled();
  });
});
