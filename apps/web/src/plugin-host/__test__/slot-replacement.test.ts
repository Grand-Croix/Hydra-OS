import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ enabled: ['dash-owner', 'silent-owner', 'undeclared'] }));
const Region = vi.hoisted(() => () => null);

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({
      status: 200,
      body: {
        pluginIds: state.enabled,
        frontendKinds: Object.fromEntries(state.enabled.map((id) => [id, 'bundled'])),
      },
    }),
    getPluginHostContext: async () => ({ status: 200, body: { isInstanceOperator: false } }),
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [
    {
      plugin: {
        id: 'dash-owner',
        version: '0.0.0',
        frontend: async () => ({ regions: { 'dashboard-widget': Region, 'app-banner': Region } }),
      },
      slots: { replaces: ['dashboard-widget', 'app-banner'] },
    },
    {
      plugin: {
        id: 'dash-rival',
        version: '0.0.0',
        frontend: async () => ({ regions: { 'dashboard-widget': Region } }),
      },
      slots: { replaces: ['dashboard-widget'] },
    },
    {
      plugin: { id: 'silent-owner', version: '0.0.0', frontend: async () => ({}) },
      slots: { replaces: ['dashboard-widget'] },
    },
    {
      plugin: {
        id: 'undeclared',
        version: '0.0.0',
        frontend: async () => ({ regions: { 'organization-settings-extras': Region } }),
      },
    },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;

describe('loadPluginRegistry core slot replacement', () => {
  beforeEach(() => {
    state.enabled = ['dash-owner', 'silent-owner', 'undeclared'];
    vi.restoreAllMocks();
  });

  it('registers the region of a declared replacement of a replaceable core slot', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.regions?.get('dashboard-widget')).toEqual({ pluginId: 'dash-owner', region: Region });
  });

  it('drops a replacement of a core slot that core does not mark replaceable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.regions?.has('app-banner')).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      '[plugin-host] plugin "dash-owner" replaces slot "app-banner", which core does not mark replaceable; replacement dropped',
    );
  });

  it('drops a declared replacement whose module exports no region', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.regions?.get('dashboard-widget')).toEqual({ pluginId: 'dash-owner', region: Region });
    expect(warn).toHaveBeenCalledWith(
      '[plugin-host] plugin "silent-owner" replaces slot "dashboard-widget" but exports no region for it; replacement dropped',
    );
  });

  it('drops a region that the hydraos key does not declare', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.regions?.has('organization-settings-extras')).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      '[plugin-host] plugin "undeclared" exports a region for slot "organization-settings-extras", but its hydraos key does not declare the replacement; region dropped',
    );
  });

  it('keeps the first of two replacers of one slot and names both', async () => {
    state.enabled = ['dash-owner', 'dash-rival'];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.regions?.get('dashboard-widget')?.pluginId).toBe('dash-owner');
    expect(warn).toHaveBeenCalledWith(
      '[plugin-host] plugins "dash-owner" and "dash-rival" both replace slot "dashboard-widget"; the replacement by "dash-rival" is dropped',
    );
  });
});
