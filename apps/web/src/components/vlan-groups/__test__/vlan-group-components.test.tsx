import type { VlanGroup } from '@repo/api-client';
import { createEntityPanel } from '@repo/ui/components/entity-panel';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listVlanGroups, useVlanGroup } = vi.hoisted(() => ({ listVlanGroups: vi.fn(), useVlanGroup: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: { listVlanGroups: { useQuery: listVlanGroups }, getZones: { useQuery: () => ({ data: undefined }) } },
}));
vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: () => true, isLoading: false, permissions: new Set<string>() }),
}));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('../use-vlan-group', () => ({ useVlanGroup }));

import { VlanGroupDetailLayout, VlanGroupOverview } from '../vlan-group-detail';
import { vlanGroupPanel } from '../vlan-group-panel';
import { VlanGroupsTable } from '../vlan-group-table';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

const VlanGroupPanel = createEntityPanel<'vlanGroup'>({ vlanGroup: vlanGroupPanel });

const group: VlanGroup = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'phx-access',
  description: 'Access VLANs for Phoenix',
  minVid: 100,
  maxVid: 199,
  zoneId: '22222222-2222-4222-8222-222222222222',
  zone: { id: '22222222-2222-4222-8222-222222222222', name: 'phx-1' },
  vlanCount: 7,
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
};

const globalGroup: VlanGroup = {
  ...group,
  id: '33333333-3333-4333-8333-333333333333',
  name: 'global',
  zoneId: null,
  zone: null,
};

function listResult(rows: VlanGroup[]) {
  return {
    data: {
      status: 200,
      body: { data: rows, meta: { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 } },
    },
    isPending: false,
    isLoading: false,
    isFetching: false,
  };
}

function renderInApp(node: ReactNode, path = '/') {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: [path] }) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('VlanGroupsTable', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders the zone chip, vlan count and vid range, and marks zone-less groups global', async () => {
    listVlanGroups.mockReturnValue(listResult([group, globalGroup]));

    renderInApp(<VlanGroupsTable />);

    expect(await screen.findByText('phx-access')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getAllByText('100–199')).toHaveLength(2);
    expect(screen.getByText('Global')).toBeInTheDocument();
  });

  it('swaps the card for the blank slate when the unfiltered list is empty', async () => {
    listVlanGroups.mockReturnValue(listResult([]));

    renderInApp(<VlanGroupsTable blankSlate={<p>Create the first VLAN group</p>} />);

    expect(await screen.findByText('Create the first VLAN group')).toBeInTheDocument();
  });
});

describe('VlanGroupDetailLayout', () => {
  it('renders the zone chip, vid range and the vlan count in the tab', async () => {
    useVlanGroup.mockReturnValue({ item: group, isPending: false });

    renderInApp(
      <VlanGroupDetailLayout vlanGroupId={group.id}>
        <p>tab content</p>
      </VlanGroupDetailLayout>,
      `/ipam/vlan-groups/${group.id}`,
    );

    expect(await screen.findByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('VID range: 100–199')).toBeInTheDocument();
    expect(screen.getAllByText('VLANs (7)').length).toBeGreaterThan(0);
  });

  it('offers edit and delete only for a zoned group', async () => {
    useVlanGroup.mockReturnValue({ item: globalGroup, isPending: false });

    renderInApp(
      <VlanGroupDetailLayout vlanGroupId={globalGroup.id}>
        <p>tab content</p>
      </VlanGroupDetailLayout>,
      `/ipam/vlan-groups/${globalGroup.id}`,
    );

    expect(await screen.findByText('Global')).toBeInTheDocument();
    expect(screen.queryByText('Edit')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('says the group is missing when the read finds nothing', async () => {
    useVlanGroup.mockReturnValue({ item: null, isPending: false });

    renderInApp(
      <VlanGroupDetailLayout vlanGroupId={group.id}>
        <p>tab content</p>
      </VlanGroupDetailLayout>,
      `/ipam/vlan-groups/${group.id}`,
    );

    expect(await screen.findByText('VLAN group not found.')).toBeInTheDocument();
  });
});

describe('VlanGroupOverview', () => {
  it('shows the group facts', async () => {
    useVlanGroup.mockReturnValue({ item: group, isPending: false });

    renderInApp(<VlanGroupOverview vlanGroupId={group.id} />);

    expect(await screen.findByText('Access VLANs for Phoenix')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });
});

describe('vlanGroupPanel', () => {
  it('lists the zone, range and vlan count of the group', async () => {
    useVlanGroup.mockReturnValue({ item: group, isPending: false });

    renderInApp(<VlanGroupPanel kind="vlanGroup" id={group.id} onClose={vi.fn()} />);

    expect(await screen.findByText('phx-access')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('100–199')).toBeInTheDocument();
  });

  it('offers edit for a zoned group but not for a global one', async () => {
    useVlanGroup.mockReturnValue({ item: group, isPending: false });
    const { unmount } = renderInApp(<VlanGroupPanel kind="vlanGroup" id={group.id} onClose={vi.fn()} />);
    expect(await screen.findByText('Edit')).toBeInTheDocument();
    unmount();

    useVlanGroup.mockReturnValue({ item: globalGroup, isPending: false });
    renderInApp(<VlanGroupPanel kind="vlanGroup" id={globalGroup.id} onClose={vi.fn()} />);
    expect(await screen.findByText('global')).toBeInTheDocument();
    expect(screen.queryByText('Edit')).not.toBeInTheDocument();
  });
});
