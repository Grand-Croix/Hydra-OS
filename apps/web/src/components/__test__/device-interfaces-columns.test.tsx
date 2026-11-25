// Proves every interface-table row emits one cell per header, in both variants, in view and in edit mode with a new row.
// Renders DeviceInterfaces under a memory router with the API, permissions and side panels mocked.
import type { DcimInterface } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listDeviceInterfaces } = vi.hoisted(() => ({ listDeviceInterfaces: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: {
    listDeviceInterfaces: { useQuery: listDeviceInterfaces },
    bulkUpdateDeviceInterfaces: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
    updateIpAddress: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
  },
}));
vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('~/components/connection-card', () => ({ CableCell: () => null, FarEndCell: () => null }));
vi.mock('~/components/interfaces/set-primary-ips-dialog', () => ({ SetPrimaryIpsDialog: () => null }));
vi.mock('~/components/interfaces/add-ip-form', () => ({ AddIpPopover: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DeviceInterfaces } from '../device-interfaces';

const DEVICE_ID = '00000000-0000-4000-8000-000000000001';

function makeInterface(overrides: Partial<DcimInterface>): DcimInterface {
  return {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'eth0',
    type: null,
    enabled: true,
    mtu: null,
    macAddress: null,
    speed: null,
    mgmtOnly: false,
    markConnected: false,
    mode: null,
    description: null,
    linkType: 'ETHERNET',
    guid: null,
    portState: null,
    maxSpeedGbps: null,
    pciDeviceId: null,
    lldpNeighborName: null,
    lldpNeighborPort: null,
    lldpNeighborDescr: null,
    lldpNeighborMgmtIp: null,
    driver: null,
    operstate: null,
    linkOperUp: null,
    linkPhysicalUp: null,
    deviceId: DEVICE_ID,
    device: { id: DEVICE_ID, name: 'gpu-01', role: 'Server' },
    lagId: null,
    lag: null,
    parentId: null,
    parent: null,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
    tags: [],
    cable: null,
    connectedEndpoint: null,
    pathStatus: 'notCabled',
    occupied: false,
    ipAddresses: [],
    ...overrides,
  };
}

const ethernet = makeInterface({ mgmtOnly: true, lldpNeighborName: 'leaf-01' });
const infiniband = makeInterface({ id: '00000000-0000-4000-8000-000000000003', name: 'ib0', linkType: 'INFINIBAND' });

window.scrollTo = vi.fn();

function renderTables() {
  const rootRoute = createRootRoute({ component: () => <DeviceInterfaces deviceId={DEVICE_ID} /> });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function headersOf(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('columnheader')
    .map((th) => th.textContent ?? '');
}

function bodyRowsOf(table: HTMLElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'));
}

function expectOneCellPerHeader(table: HTMLElement, rowCount: number) {
  const headers = headersOf(table);
  const rows = bodyRowsOf(table);
  expect(rows).toHaveLength(rowCount);
  for (const row of rows) expect(row.cells).toHaveLength(headers.length);
}

describe('DeviceInterfaces columns', () => {
  beforeEach(() => {
    listDeviceInterfaces.mockReturnValue({ data: { status: 200, body: [ethernet, infiniband] }, isPending: false });
  });

  it('emits one cell per header in view mode', async () => {
    renderTables();
    const [ethernetTable, infinibandTable] = await screen.findAllByRole('table');

    expectOneCellPerHeader(ethernetTable, 1);
    expectOneCellPerHeader(infinibandTable, 1);
  });

  it('puts the Mgmt cell between Connected and LLDP Neighbor', async () => {
    renderTables();
    const [ethernetTable] = await screen.findAllByRole('table');
    const headers = headersOf(ethernetTable);
    const cells = bodyRowsOf(ethernetTable)[0].cells;

    expect(headers.slice(headers.indexOf('Connected'), headers.indexOf('Connected') + 3)).toEqual([
      'Connected',
      'Mgmt',
      'LLDP Neighbor',
    ]);
    expect(cells[headers.indexOf('Mgmt')]).toHaveTextContent('yes');
    expect(cells[headers.indexOf('LLDP Neighbor')]).toHaveTextContent('leaf-01');
  });

  it('emits one cell per header in edit mode, for existing and new rows', async () => {
    renderTables();
    await screen.findAllByRole('table');

    for (const edit of screen.getAllByRole('button', { name: /Edit/ })) fireEvent.click(edit);
    for (const add of await screen.findAllByRole('button', { name: /Add interface/ })) fireEvent.click(add);

    const [ethernetTable, infinibandTable] = screen.getAllByRole('table');
    expectOneCellPerHeader(ethernetTable, 2);
    expectOneCellPerHeader(infinibandTable, 2);
  });
});
