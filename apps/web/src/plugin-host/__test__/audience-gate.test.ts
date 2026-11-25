// loadPluginRegistry with a declared audience on each plugin: which frontend modules load for a tenant, an operator
// and a staff viewer. The hub client and the plugin list are doubles.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type HostContext = Record<string, boolean> | 'unauthorized' | 'down';

const TENANT = { isInstanceOperator: false, isOperatorAudience: false, isStaff: false };
const OPERATOR = { isInstanceOperator: true, isOperatorAudience: true, isStaff: false };
const STAFF = { isInstanceOperator: false, isOperatorAudience: true, isStaff: true };
const ENABLED = ['tenant-thing', 'operator-thing', 'legacy-thing', 'staff-thing', 'both-thing', 'staff-public'];

const state = vi.hoisted((): { context: HostContext; enabled: string[] } => ({ context: 'down', enabled: [] }));

const frontends = vi.hoisted(() => {
  const rooted = (id: string) => vi.fn(async () => ({ rootRoute: { component: () => null, label: id } }));
  return {
    'tenant-thing': rooted('tenant-thing'),
    'operator-thing': rooted('operator-thing'),
    'legacy-thing': rooted('legacy-thing'),
    'staff-thing': rooted('staff-thing'),
    'both-thing': rooted('both-thing'),
    'odd-thing': rooted('odd-thing'),
    'proto-thing': rooted('proto-thing'),
    'staff-public': vi.fn(async () => ({
      publicRoutes: [{ path: '/ext/staff/page', layout: 'navbar', label: 'Staff Page', component: () => null }],
    })),
  };
});

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({
      status: 200,
      body: {
        pluginIds: state.enabled,
        frontendKinds: Object.fromEntries(state.enabled.map((id) => [id, 'bundled'])),
      },
    }),
    getPluginHostContext: async () => {
      if (state.context === 'down') throw new TypeError('Failed to fetch');
      if (state.context === 'unauthorized') return { status: 401, body: {} };
      return { status: 200, body: state.context };
    },
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [
    { plugin: { id: 'tenant-thing', version: '0.0.0', frontend: frontends['tenant-thing'] } },
    { plugin: { id: 'operator-thing', version: '0.0.0', audience: 'operator', frontend: frontends['operator-thing'] } },
    { plugin: { id: 'legacy-thing', version: '0.0.0', operatorOnly: true, frontend: frontends['legacy-thing'] } },
    { plugin: { id: 'staff-thing', version: '0.0.0', audience: 'staff', frontend: frontends['staff-thing'] } },
    {
      plugin: {
        id: 'both-thing',
        version: '0.0.0',
        operatorOnly: true,
        audience: 'tenant',
        frontend: frontends['both-thing'],
      },
    },
    { plugin: { id: 'odd-thing', version: '0.0.0', audience: 'admin', frontend: frontends['odd-thing'] } },
    { plugin: { id: 'proto-thing', version: '0.0.0', audience: 'constructor', frontend: frontends['proto-thing'] } },
    { plugin: { id: 'staff-public', version: '0.0.0', audience: 'staff', frontend: frontends['staff-public'] } },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;

async function registryFor(context: HostContext) {
  state.context = context;
  return loadPluginRegistry(noCorePath);
}

async function routeIdsFor(context: HostContext): Promise<string[]> {
  return [...(await registryFor(context)).routes.keys()];
}

beforeEach(() => {
  state.context = TENANT;
  state.enabled = [...ENABLED];
  for (const frontend of Object.values(frontends)) frontend.mockClear();
});

describe('loadPluginRegistry audience gate', () => {
  it('loads a staff plugin for nobody while the hub reports no staff', async () => {
    for (const context of [TENANT, OPERATOR]) {
      const registry = await registryFor(context);

      expect(registry.routes.has('staff-thing')).toBe(false);
    }
    expect(frontends['staff-thing']).toHaveBeenCalledTimes(0);
  });

  it('loads a staff plugin for a staff viewer', async () => {
    expect(await routeIdsFor(STAFF)).toEqual([
      'tenant-thing',
      'operator-thing',
      'legacy-thing',
      'staff-thing',
      'both-thing',
    ]);
  });

  it('loads an operator plugin for the instance operator and for staff, and not for a tenant', async () => {
    expect(await routeIdsFor(OPERATOR)).toContain('operator-thing');
    expect(await routeIdsFor(STAFF)).toContain('operator-thing');
    expect(await routeIdsFor(TENANT)).not.toContain('operator-thing');
  });

  it('treats operatorOnly as the operator audience', async () => {
    expect(await routeIdsFor(OPERATOR)).toContain('legacy-thing');
    expect(await routeIdsFor(STAFF)).toContain('legacy-thing');
    expect(await routeIdsFor(TENANT)).not.toContain('legacy-thing');
  });

  it('applies the stricter of operatorOnly and audience', async () => {
    expect(await routeIdsFor(TENANT)).not.toContain('both-thing');
    expect(await routeIdsFor(OPERATOR)).toContain('both-thing');
  });

  it('does not call frontend() of a plugin outside the audience', async () => {
    await registryFor(TENANT);

    expect(frontends['operator-thing']).toHaveBeenCalledTimes(0);
    expect(frontends['legacy-thing']).toHaveBeenCalledTimes(0);
    expect(frontends['both-thing']).toHaveBeenCalledTimes(0);
    expect(frontends['staff-thing']).toHaveBeenCalledTimes(0);
    expect(frontends['staff-public']).toHaveBeenCalledTimes(0);
    expect(frontends['tenant-thing']).toHaveBeenCalledTimes(1);
  });

  it('skips a plugin with an unknown audience and logs it', async () => {
    state.enabled = [...ENABLED, 'odd-thing', 'proto-thing'];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const ids = await routeIdsFor(STAFF);

    expect(ids).not.toContain('odd-thing');
    expect(ids).not.toContain('proto-thing');
    expect(ids).toContain('tenant-thing');
    expect(frontends['odd-thing']).toHaveBeenCalledTimes(0);
    expect(frontends['proto-thing']).toHaveBeenCalledTimes(0);
    expect(consoleError.mock.calls).toEqual([
      ['[plugin-host] plugin "odd-thing" declares the unknown audience "admin"; not loaded'],
      ['[plugin-host] plugin "proto-thing" declares the unknown audience "constructor"; not loaded'],
    ]);
    consoleError.mockRestore();
  });

  it('reads the answer of an older hub', async () => {
    const ids = await routeIdsFor({ isInstanceOperator: true });

    expect(ids).toContain('legacy-thing');
    expect(ids).toContain('operator-thing');
    expect(ids).not.toContain('staff-thing');
  });

  it('closes each audience but tenant when the host context is refused or fails', async () => {
    expect(await routeIdsFor('unauthorized')).toEqual(['tenant-thing']);
    expect(await routeIdsFor('down')).toEqual(['tenant-thing']);
  });

  it('gives no public route of a staff plugin to a viewer outside the audience', async () => {
    expect((await registryFor(TENANT)).publicRoutes).toEqual([]);
    expect((await registryFor('unauthorized')).publicRoutes).toEqual([]);
    expect((await registryFor(STAFF)).publicRoutes.map((entry) => entry.pluginId)).toEqual(['staff-public']);
  });
});
