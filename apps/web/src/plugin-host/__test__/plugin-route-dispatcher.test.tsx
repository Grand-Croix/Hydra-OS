import type { PluginRouteProps } from '@hydrahost/plugin-sdk';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PluginRegistry, RouteRegistryEntry } from '../registry';

const registry: PluginRegistry = { slots: new Map(), routes: new Map(), publicRoutes: [] };
const location = { pathname: '/plugins/demo', searchStr: '' };

vi.mock('../plugin-registry-provider', () => ({ usePluginRegistry: () => registry }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useLocation: () => location,
}));
vi.mock('@repo/auth/client', () => ({ useSession: () => ({ data: null }) }));
vi.mock('~/hooks/use-active-organization-id', () => ({ useActiveOrganizationId: () => 'org-1' }));
vi.mock('~/components/boot-screen', () => ({ BootScreen: () => 'booting' }));

const { PluginRouteDispatcher } = await import('../plugin-route-dispatcher');

function RootPage({ splat, organizationId }: PluginRouteProps) {
  return <div>{`root:${splat}:${organizationId}`}</div>;
}

function demoEntry(table: RouteRegistryEntry['table']): RouteRegistryEntry {
  return { pluginId: 'demo', route: { component: RootPage, label: 'Demo' }, table, audience: 'tenant' };
}

afterEach(() => {
  registry.routes.clear();
  vi.restoreAllMocks();
});

describe('PluginRouteDispatcher', () => {
  it('renders the root route with the splat and the active organization', () => {
    registry.routes.set('demo', demoEntry([]));

    render(<PluginRouteDispatcher pluginId="demo" splat="settings/keys" />);

    expect(screen.getByText('root:settings/keys:org-1')).toBeInTheDocument();
  });

  it('renders the root route for a path that the table of the plugin declares', () => {
    const UserPage = vi.fn(() => <div>user</div>);
    registry.routes.set(
      'demo',
      demoEntry([{ kind: 'route', pluginId: 'demo', path: '/users/$userId', options: { component: UserPage } }]),
    );

    render(<PluginRouteDispatcher pluginId="demo" splat="users/42" />);

    expect(screen.getByText('root:users/42:org-1')).toBeInTheDocument();
    expect(UserPage).not.toHaveBeenCalled();
  });
});
