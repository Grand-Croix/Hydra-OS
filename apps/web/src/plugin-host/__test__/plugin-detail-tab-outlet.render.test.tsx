import type { EntityDetailTabsContribution, EntityDetailTabSlotProps } from '@hydrahost/plugin-sdk';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotFound } from '~/components/not-found';

import type { PluginRegistry } from '../registry';

const registry: PluginRegistry = { slots: new Map(), routes: new Map(), publicRoutes: [] };
const permissions = { can: (_resource: string, _action: string) => false, isLoading: false };

vi.mock('../plugin-registry-provider', () => ({ usePluginRegistry: () => registry }));
vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => permissions }));
vi.mock('~/hooks/use-active-organization-id', () => ({ useActiveOrganizationId: () => 'org-1' }));
vi.mock('~/components/boot-screen', () => ({ BootScreen: () => 'booting' }));

const { PluginDetailTabOutlet } = await import('../plugin-detail-tab-outlet');

function Probe({ entity, entityId, organizationId }: EntityDetailTabSlotProps) {
  return (
    <div>
      probe:{entity}:{entityId}:{organizationId}
    </div>
  );
}

function register(contribution: Partial<EntityDetailTabsContribution> = {}) {
  registry.slots.set('entity-detail-tabs', [
    {
      pluginId: 'power',
      contribution: {
        entity: 'device',
        segment: 'power-graph',
        label: 'Power graph',
        component: Probe,
        ...contribution,
      },
    },
  ]);
}

afterEach(() => {
  registry.slots.clear();
  permissions.can = () => false;
});

describe('PluginDetailTabOutlet', () => {
  it('renders the component with the entity id and the organization id', () => {
    register();

    render(<PluginDetailTabOutlet entity="device" entityId="d-1" pluginId="power" segment="power-graph" />);

    expect(screen.getByText('probe:device:d-1:org-1')).toBeInTheDocument();
  });

  it('renders the access-denied card when the permission is absent', () => {
    register({ requiredPermission: { resource: 'device', action: 'power-control' } });

    render(<PluginDetailTabOutlet entity="device" entityId="d-1" pluginId="power" segment="power-graph" />);

    expect(screen.getByText("You don't have permission to open this page.")).toBeInTheDocument();
    expect(screen.queryByText(/probe:/)).not.toBeInTheDocument();
  });

  it('renders the not-found state for an unknown plugin tab', async () => {
    register();
    const rootRoute = createRootRoute({
      notFoundComponent: NotFound,
      component: () => <PluginDetailTabOutlet entity="device" entityId="d-1" pluginId="power" segment="missing" />,
    });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await router.load();

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('heading', { name: 'Page Not Found' }, { timeout: 10_000 })).toBeInTheDocument();
  });
});
