import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listInterfaces } = vi.hoisted(() => ({ listInterfaces: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: {
    getZones: { useQuery: () => ({ data: undefined }) },
    listDcimRacks: { useQuery: () => ({ data: undefined }) },
    listDcimInterfaces: { useQuery: listInterfaces },
  },
}));
vi.mock('~/components/tag-filter', () => ({
  TableTagFilter: () => <div>tag filter</div>,
  useTagIdParam: () => ['33333333-3333-4333-8333-333333333333'],
}));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('~/components/connection-card', () => ({
  CableCell: () => null,
  FarEndCell: () => null,
  ConnectionActions: () => null,
}));

import { InterfaceTable } from '../interface-table';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

function renderAt(url: string) {
  const rootRoute = createRootRoute({ component: () => <InterfaceTable /> });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: [url] }) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('InterfaceTable', () => {
  beforeEach(() => {
    listInterfaces.mockReturnValue({
      data: { status: 200, body: { data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } } },
      isPending: false,
      isLoading: false,
      isFetching: false,
    });
  });

  it('shows the interface pills from the URL and sends them with the tags', async () => {
    renderAt('/?filters=fabric:eq:east-west|kind:eq:virtual|hasIp:eq:No|mgmtOnly:eq:Yes');

    for (const label of ['Fabric = east-west', 'Kind = virtual', 'Has IP = No', 'Mgmt only = Yes']) {
      expect(await screen.findByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('tag filter')).toBeInTheDocument();
    expect(listInterfaces).toHaveBeenLastCalledWith(
      expect.objectContaining({
        queryData: {
          query: expect.objectContaining({
            filters: 'fabric:eq:east-west|kind:eq:virtual|hasIp:eq:No|mgmtOnly:eq:Yes',
            tagId: ['33333333-3333-4333-8333-333333333333'],
          }),
        },
      }),
    );
  });
});
