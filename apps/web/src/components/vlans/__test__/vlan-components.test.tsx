import type { Vlan } from '@repo/api-client';
import { createEntityPanel } from '@repo/ui/components/entity-panel';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listVlans, useVlan } = vi.hoisted(() => ({ listVlans: vi.fn(), useVlan: vi.fn() }));

vi.mock('~/lib/api', () => {
  const empty = { useQuery: () => ({ data: undefined }) };
  return {
    tsr: {
      listVlans: { useQuery: listVlans },
      getZones: empty,
      listVlanGroups: empty,
      listVrfs: empty,
      listPrefixes: empty,
    },
  };
});
vi.mock('~/components/tag-filter', () => ({
  TableTagFilter: () => <div>tag filter</div>,
  useTagIdParam: () => [],
}));
vi.mock('~/components/tags-editor', () => ({ TagsEditor: () => <div>tags editor</div> }));
vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: () => true, isLoading: false, permissions: new Set<string>() }),
}));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('../use-vlan', () => ({ useVlan }));

import { VlanDetailLayout, VlanOverview } from '../vlan-detail';
import { vlanPanel } from '../vlan-panel';
import { VlansTable } from '../vlan-table';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

const VlanPanel = createEntityPanel<'vlan'>({ vlan: vlanPanel });

const vlan: Vlan = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'storage',
  vid: 120,
  description: 'Storage fabric',
  status: 'ACTIVE',
  role: 'MANAGEMENT',
  tagServers: false,
  tagBridges: true,
  organizationId: '22222222-2222-4222-8222-222222222222',
  vrfId: '33333333-3333-4333-8333-333333333333',
  vrf: { id: '33333333-3333-4333-8333-333333333333', name: 'tenant-9-114-134' },
  zoneId: '44444444-4444-4444-8444-444444444444',
  zone: { id: '44444444-4444-4444-8444-444444444444', name: 'phx-1' },
  vlanGroupId: '55555555-5555-4555-8555-555555555555',
  vlanGroup: { id: '55555555-5555-4555-8555-555555555555', name: 'phx-access' },
  prefixCount: 2,
  tags: [{ id: '66666666-6666-4666-8666-666666666666', name: 'fabric', slug: 'fabric', color: '9e9e9e' }],
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
  deletedAt: null,
};

const meta = { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 };

function listResult(rows: Vlan[]) {
  return {
    data: { status: 200, body: { data: rows, meta: { ...meta, totalItems: rows.length } } },
    isPending: false,
    isLoading: false,
    isFetching: false,
  };
}

function renderInApp(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('VlansTable', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders a row per vlan with its zone, group and vrf chips', async () => {
    listVlans.mockReturnValue(listResult([vlan]));

    renderInApp(<VlansTable />);

    expect(await screen.findByText('storage')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('phx-access')).toBeInTheDocument();
    expect(screen.getByText('tenant-9-114-134')).toBeInTheDocument();
    expect(screen.getByText('fabric')).toBeInTheDocument();
    expect(screen.getByText('tag filter')).toBeInTheDocument();
  });

  it('drops the column of the page it is embedded in and pins the list query', async () => {
    listVlans.mockReturnValue(listResult([vlan]));

    renderInApp(<VlansTable filter={{ vlanGroupId: vlan.vlanGroupId ?? undefined }} hide="vlanGroup" />);

    expect(await screen.findByText('storage')).toBeInTheDocument();
    expect(screen.queryByText('phx-access')).not.toBeInTheDocument();
    expect(listVlans.mock.calls[0][0].queryData.query.vlanGroupId).toBe(vlan.vlanGroupId);
  });

  it('swaps the card for the blank slate when the unfiltered list is empty', async () => {
    listVlans.mockReturnValue(listResult([]));

    renderInApp(<VlansTable blankSlate={<p>Create the first VLAN</p>} />);

    expect(await screen.findByText('Create the first VLAN')).toBeInTheDocument();
    expect(screen.queryByText('No VLANs found')).not.toBeInTheDocument();
  });
});

describe('VlanDetailLayout', () => {
  it('renders the header with the vid, zone, tags editor and actions', async () => {
    useVlan.mockReturnValue({ item: vlan, isPending: false });

    renderInApp(
      <VlanDetailLayout vlanId={vlan.id}>
        <p>tab content</p>
      </VlanDetailLayout>,
    );

    expect(await screen.findByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('tags editor')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Prefixes\s*2$/ })).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.getByText('tab content')).toBeInTheDocument();
  });

  it('says the vlan is missing when the read finds nothing', async () => {
    useVlan.mockReturnValue({ item: null, isPending: false });

    renderInApp(
      <VlanDetailLayout vlanId={vlan.id}>
        <p>tab content</p>
      </VlanDetailLayout>,
    );

    expect(await screen.findByText('VLAN not found.')).toBeInTheDocument();
    expect(screen.queryByText('tab content')).not.toBeInTheDocument();
  });
});

describe('VlanOverview', () => {
  it('shows the vlan facts with every reference as a chip', async () => {
    useVlan.mockReturnValue({ item: vlan, isPending: false });

    renderInApp(<VlanOverview vlanId={vlan.id} />);

    expect(await screen.findByText('Management')).toBeInTheDocument();
    expect(screen.getByText('Storage fabric')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /phx-access/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /tenant-9-114-134/ })).toBeInTheDocument();
  });

  // an untagged side renders the address on the parent nic, so the overview must say which side it is
  it('shows which side tags the vlan', async () => {
    useVlan.mockReturnValue({ item: vlan, isPending: false });

    renderInApp(<VlanOverview vlanId={vlan.id} />);

    expect((await screen.findByText('Tag on servers')).parentElement).toHaveTextContent('No');
    expect(screen.getByText('Tag on zone controllers').parentElement).toHaveTextContent('Yes');
  });
});

describe('vlanPanel', () => {
  it('lists the vlan facts, references and tags', async () => {
    useVlan.mockReturnValue({ item: vlan, isPending: false });

    renderInApp(<VlanPanel kind="vlan" id={vlan.id} onClose={vi.fn()} />);

    expect(await screen.findByText('storage (120)')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('fabric')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });
});
