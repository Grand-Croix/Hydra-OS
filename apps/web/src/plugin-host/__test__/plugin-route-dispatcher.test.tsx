import type { PluginDeclaredRouteProps, PluginRawSearch, PluginRouteDef, PluginRouteProps } from '@hydrahost/plugin-sdk';
import { render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PluginRegistry, RouteRegistryEntry } from '../registry';

const registry: PluginRegistry = { slots: new Map(), routes: new Map(), publicRoutes: [] };
const location: { pathname: string; searchStr: string; search: Record<string, unknown> } = {
  pathname: '/plugins/demo',
  searchStr: '',
  search: {},
};
const permissions = { can: (_resource: string, _action: string) => false, isLoading: false };

vi.mock('../plugin-registry-provider', () => ({ usePluginRegistry: () => registry }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useLocation: () => location,
}));
vi.mock('@repo/auth/client', () => ({ useSession: () => ({ data: null }) }));
vi.mock('~/hooks/use-active-organization-id', () => ({ useActiveOrganizationId: () => 'org-1' }));
vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => permissions }));
vi.mock('~/components/boot-screen', () => ({ BootScreen: () => 'booting' }));

const { PluginRouteDispatcher } = await import('../plugin-route-dispatcher');

function RootPage({ splat }: PluginRouteProps) {
  return <div>root:{splat}</div>;
}

function UserPage({ params }: PluginDeclaredRouteProps<PluginRawSearch>) {
  return <div>user:{params.userId}</div>;
}

function demoEntry(table: RouteRegistryEntry['table']): RouteRegistryEntry {
  return { pluginId: 'demo', route: { component: RootPage, label: 'Demo' }, table };
}

afterEach(() => {
  registry.routes.clear();
  location.search = {};
  location.searchStr = '';
  permissions.can = () => false;
  vi.restoreAllMocks();
});

describe('PluginRouteDispatcher declared routes', () => {
  it('renders the declared route that matches the splat, with its params', () => {
    registry.routes.set('demo', demoEntry([{ path: 'users/$userId', component: UserPage }]));

    render(<PluginRouteDispatcher pluginId="demo" splat="users/42" />);

    expect(screen.getByText('user:42')).toBeInTheDocument();
  });

  it('falls back to the root route for an undeclared splat', () => {
    registry.routes.set('demo', demoEntry([{ path: 'users/$userId', component: UserPage }]));

    render(<PluginRouteDispatcher pluginId="demo" splat="settings/keys" />);

    expect(screen.getByText('root:settings/keys')).toBeInTheDocument();
  });

  it('passes the validated search to the declared route', () => {
    location.search = { page: '3' };
    location.searchStr = '?page=3';
    const pageRoute: PluginRouteDef<{ page: number }> = {
      path: '',
      component: ({ search }) => <div>page:{search.page}</div>,
      validateSearch: (search) => ({ page: Number(search.page) }),
    };
    registry.routes.set('demo', demoEntry([pageRoute]));

    render(<PluginRouteDispatcher pluginId="demo" splat="" />);

    expect(screen.getByText('page:3')).toBeInTheDocument();
  });

  it('shows the plugin error state when validateSearch throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const pageRoute: PluginRouteDef<{ page: number }> = {
      path: '',
      component: ({ search }) => <div>page:{search.page}</div>,
      validateSearch: () => {
        throw new Error('bad page');
      },
    };
    registry.routes.set('demo', demoEntry([pageRoute]));

    render(<PluginRouteDispatcher pluginId="demo" splat="" />);

    expect(screen.getByText(/failed to render: bad page/)).toBeInTheDocument();
  });

  it('keeps the declared page mounted when only the search changes', () => {
    let mounts = 0;
    function PagedList({ search }: PluginDeclaredRouteProps<{ page: number }>) {
      useEffect(() => {
        mounts += 1;
      }, []);
      return <div>page:{search.page}</div>;
    }
    registry.routes.set(
      'demo',
      demoEntry([{ path: '', component: PagedList, validateSearch: (search) => ({ page: Number(search.page) }) }]),
    );
    location.search = { page: '1' };
    location.searchStr = '?page=1';
    const { rerender } = render(<PluginRouteDispatcher pluginId="demo" splat="" />);

    location.search = { page: '2' };
    location.searchStr = '?page=2';
    rerender(<PluginRouteDispatcher pluginId="demo" splat="" />);

    expect(screen.getByText('page:2')).toBeInTheDocument();
    expect(mounts).toBe(1);
  });

  it('clears the plugin error state when the search changes after validateSearch threw', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const pageRoute: PluginRouteDef<{ page: number }> = {
      path: '',
      component: ({ search }) => <div>page:{search.page}</div>,
      validateSearch: (search) => {
        if (search.page === 'bad') throw new Error('bad page');
        return { page: Number(search.page) };
      },
    };
    registry.routes.set('demo', demoEntry([pageRoute]));
    location.search = { page: 'bad' };
    location.searchStr = '?page=bad';
    const { rerender } = render(<PluginRouteDispatcher pluginId="demo" splat="" />);
    expect(screen.getByText(/failed to render: bad page/)).toBeInTheDocument();

    location.search = { page: '2' };
    location.searchStr = '?page=2';
    rerender(<PluginRouteDispatcher pluginId="demo" splat="" />);

    expect(screen.getByText('page:2')).toBeInTheDocument();
  });

  it('denies a declared route whose permission the member does not hold', () => {
    registry.routes.set(
      'demo',
      demoEntry([{ path: '', component: UserPage, requiredPermission: { resource: 'billing', action: 'read' } }]),
    );

    render(<PluginRouteDispatcher pluginId="demo" splat="" />);

    expect(screen.getByText("You don't have permission to open this page.")).toBeInTheDocument();
  });

  it('renders a declared route whose permission the member holds', () => {
    permissions.can = (resource, action) => resource === 'billing' && action === 'read';
    registry.routes.set(
      'demo',
      demoEntry([
        { path: 'users/$userId', component: UserPage, requiredPermission: { resource: 'billing', action: 'read' } },
      ]),
    );

    render(<PluginRouteDispatcher pluginId="demo" splat="users/7" />);

    expect(screen.getByText('user:7')).toBeInTheDocument();
  });
});
