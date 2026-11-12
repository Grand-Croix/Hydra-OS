import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ isInstanceOperator: false, enabled: ['panel-host', 'panel-filler'] }));

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({
      status: 200,
      body: {
        pluginIds: state.enabled,
        frontendKinds: Object.fromEntries(state.enabled.map((id) => [id, 'bundled'])),
      },
    }),
    getPluginHostContext: async () => ({ status: 200, body: { isInstanceOperator: state.isInstanceOperator } }),
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [
    {
      plugin: {
        id: 'panel-host',
        version: '0.0.0',
        operatorOnly: true,
        frontend: async () => ({ rootRoute: { component: () => null, label: 'Panel Host' } }),
      },
      slots: { defines: ['panel-host/panels'] },
    },
    {
      plugin: {
        id: 'panel-filler',
        version: '0.0.0',
        frontend: async () => ({
          slots: {
            'panel-host/panels': [{ label: 'Filler Panel' }],
            'made-up/slot': [{ label: 'Lost Panel' }],
            'dashboard-widget': [{ component: () => null }],
          },
        }),
      },
    },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;

describe('loadPluginRegistry slot rule', () => {
  beforeEach(() => {
    state.isInstanceOperator = false;
    state.enabled = ['panel-host', 'panel-filler'];
    vi.restoreAllMocks();
  });

  it('accepts a contribution to a slot that an enabled plugin defines, though the definer loads only for operators', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.routes.has('panel-host')).toBe(false);
    expect(registry.slots.get('panel-host/panels')).toEqual([
      { pluginId: 'panel-filler', contribution: { label: 'Filler Panel' } },
    ]);
  });

  it('drops a contribution to a slot whose definer is disabled and names both plugins', async () => {
    state.enabled = ['panel-filler'];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.slots.has('panel-host/panels')).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      '[plugin-host] plugin "panel-filler" fills slot "panel-host/panels", but plugin "panel-host", which defines it, is disabled; contribution dropped',
    );
  });

  it('drops a contribution to a slot that no installed plugin defines', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.slots.has('made-up/slot')).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      '[plugin-host] plugin "panel-filler" fills slot "made-up/slot", which no installed plugin defines; contribution dropped',
    );
  });

  it('keeps the core slot contributions of a plugin whose other contributions drop', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.slots.get('dashboard-widget')?.map(({ pluginId }) => pluginId)).toEqual(['panel-filler']);
  });
});
