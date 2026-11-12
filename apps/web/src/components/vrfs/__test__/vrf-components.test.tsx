import type { Vrf } from '@repo/api-client';
import { createEntityPanel } from '@repo/ui/components/entity-panel';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listVrfs, useVrf } = vi.hoisted(() => ({ listVrfs: vi.fn(), useVrf: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: { listVrfs: { useQuery: listVrfs }, getZones: { useQuery: () => ({ data: undefined }) } },
}));
vi.mock('~/components/tag-filter', () => ({
  TableTagFilter: () => <div>tag filter</div>,
  useTagIdParam: () => [],
}));
vi.mock('~/components/tags-editor', () => ({ TagsEditor: () => <div>tags editor</div> }));
vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: () => true, isLoading: false, permissions: new Set<string>() }),
}));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('../use-vrf', () => ({ useVrf, invalidateVrf: vi.fn() }));

import { VrfDetailLayout, VrfOverview } from '../vrf-detail';
import { emptyVrfForm, vrfFormSchema } from '../vrf-form';
import { vrfPanel } from '../vrf-panel';
import { VrfsTable } from '../vrf-table';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

const VrfPanel = createEntityPanel<'vrf'>({ vrf: vrfPanel });

const vrf: Vrf = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'tenant-9-114-134',
  rd: '65000:9',
  description: 'PNAP Phoenix switch management',
  organizationId: '22222222-2222-4222-8222-222222222222',
  organization: { id: '22222222-2222-4222-8222-222222222222', name: 'Acme' },
  zoneId: '33333333-3333-4333-8333-333333333333',
  zone: { id: '33333333-3333-4333-8333-333333333333', name: 'phx-1' },
  prefixCount: 4,
  vlanCount: 2,
  ipAddressCount: 41,
  ipRangeCount: 1,
  tags: [{ id: '44444444-4444-4444-8444-444444444444', name: 'tenant', slug: 'tenant', color: '9e9e9e' }],
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
  deletedAt: null,
};

function listResult(rows: Vrf[]) {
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

describe('VrfsTable', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders a row per vrf with its rd, zone, counts and tags', async () => {
    listVrfs.mockReturnValue(listResult([vrf]));

    renderInApp(<VrfsTable />);

    expect(await screen.findByText('tenant-9-114-134')).toBeInTheDocument();
    expect(screen.getByText('65000:9')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('41')).toBeInTheDocument();
    expect(screen.getByText('tenant')).toBeInTheDocument();
  });

  it('swaps the card for the blank slate when the unfiltered list is empty', async () => {
    listVrfs.mockReturnValue(listResult([]));

    renderInApp(<VrfsTable blankSlate={<p>Create the first VRF</p>} />);

    expect(await screen.findByText('Create the first VRF')).toBeInTheDocument();
  });
});

describe('VrfDetailLayout', () => {
  it('renders the rd badge, zone chip, tag editor and the tab counts', async () => {
    useVrf.mockReturnValue({ item: vrf, isPending: false });

    renderInApp(
      <VrfDetailLayout vrfId={vrf.id}>
        <p>tab content</p>
      </VrfDetailLayout>,
      `/ipam/vrfs/${vrf.id}`,
    );

    expect(await screen.findByText('RD 65000:9')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('tags editor')).toBeInTheDocument();
    expect(screen.getAllByText('IP addresses (41)').length).toBeGreaterThan(0);
    expect(screen.getByText('tab content')).toBeInTheDocument();
  });

  it('says the vrf is missing when the read finds nothing', async () => {
    useVrf.mockReturnValue({ item: null, isPending: false });

    renderInApp(
      <VrfDetailLayout vrfId={vrf.id}>
        <p>tab content</p>
      </VrfDetailLayout>,
      `/ipam/vrfs/${vrf.id}`,
    );

    expect(await screen.findByText('VRF not found.')).toBeInTheDocument();
    expect(screen.getByText('tab content')).toBeInTheDocument();
  });

  it('keeps the child route mounted under the skeleton while the read is pending', async () => {
    useVrf.mockReturnValue({ item: null, isPending: true });

    const { container } = renderInApp(
      <VrfDetailLayout vrfId={vrf.id}>
        <p>tab content</p>
      </VrfDetailLayout>,
      `/ipam/vrfs/${vrf.id}`,
    );

    expect(await screen.findByText('tab content')).toBeInTheDocument();
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(2);
    expect(screen.queryByText('VRF not found.')).not.toBeInTheDocument();
  });
});

describe('VrfOverview', () => {
  it('shows the facts and contents without the organization uuid', async () => {
    useVrf.mockReturnValue({ item: vrf, isPending: false });

    renderInApp(<VrfOverview vrfId={vrf.id} />);

    expect(await screen.findByText('PNAP Phoenix switch management')).toBeInTheDocument();
    expect(screen.getByText('41')).toBeInTheDocument();
    expect(screen.queryByText(vrf.organizationId)).not.toBeInTheDocument();
  });
});

describe('vrfPanel', () => {
  it('lists the rd, zone and tags of the vrf', async () => {
    useVrf.mockReturnValue({ item: vrf, isPending: false });

    renderInApp(<VrfPanel kind="vrf" id={vrf.id} onClose={vi.fn()} />);

    expect(await screen.findByText('tenant-9-114-134')).toBeInTheDocument();
    expect(screen.getByText('phx-1')).toBeInTheDocument();
    expect(screen.getByText('tenant')).toBeInTheDocument();
  });
});

describe('vrfFormSchema', () => {
  it('accepts no zone or a zone uuid and rejects anything else', () => {
    expect(vrfFormSchema.safeParse({ ...emptyVrfForm, name: 'tenant' }).success).toBe(true);
    expect(vrfFormSchema.safeParse({ ...emptyVrfForm, name: 'tenant', zoneId: vrf.zoneId }).success).toBe(true);
    expect(vrfFormSchema.safeParse({ ...emptyVrfForm, name: 'tenant', zoneId: 'phx-1' }).success).toBe(false);
  });
});
