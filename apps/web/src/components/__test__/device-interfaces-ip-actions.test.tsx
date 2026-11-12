// Proves the interface-table IP badge actions (copy, Ctrl/Meta-click host, double-click IPAM page) and that none opens the row panel.
// Renders DeviceInterfaces under a memory router with a stub IPAM route so buildLocation resolves a real path.
import type { DcimInterface } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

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

import { toast } from 'sonner';

import { DeviceInterfaces } from '../device-interfaces';

const DEVICE_ID = '00000000-0000-4000-8000-000000000001';
const IFACE_ID = '00000000-0000-4000-8000-000000000002';
const IPV4_ID = '00000000-0000-4000-8000-000000000003';
const IPV6_ID = '00000000-0000-4000-8000-000000000004';

const iface: DcimInterface = {
  id: IFACE_ID,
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
  ipAddresses: [
    { id: IPV4_ID, address: '10.0.0.5/24', status: 'ACTIVE', dnsName: null, vrf: null },
    { id: IPV6_ID, address: '2001:db8::5/64', status: 'ACTIVE', dnsName: null, vrf: null },
  ],
};

window.scrollTo = vi.fn();

const writeText = vi.fn<(value: string) => Promise<void>>();
let openSpy: MockInstance<Window['open']>;

function renderTable() {
  const rootRoute = createRootRoute({ component: Outlet });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <DeviceInterfaces deviceId={DEVICE_ID} />,
  });
  const ipRoute = createRoute({ getParentRoute: () => rootRoute, path: '/ipam/ip-addresses/$ipAddressId' });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, ipRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function panelOf(router: ReturnType<typeof renderTable>): unknown {
  const search: Record<string, unknown> = router.state.location.search;
  return search.panel;
}

async function settle() {
  await act(async () => {});
}

describe('DeviceInterfaces IP badge actions', () => {
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    listDeviceInterfaces.mockReturnValue({ data: { status: 200, body: [iface] }, isPending: false });
  });

  afterEach(() => {
    openSpy.mockRestore();
    vi.clearAllMocks();
  });

  it('copies the address with a success toast and keeps the panel closed', async () => {
    const router = renderTable();

    fireEvent.click(await screen.findByText('10.0.0.5/24'), { detail: 1 });

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Copied 10.0.0.5/24'));
    await settle();
    expect(writeText).toHaveBeenCalledWith('10.0.0.5/24');
    expect(panelOf(router)).toBeUndefined();
  });

  it('opens the panel when the same row is clicked outside the badge', async () => {
    const router = renderTable();

    fireEvent.click(await screen.findByText('eth0'), { detail: 1 });

    await waitFor(() => expect(panelOf(router)).toBe(IFACE_ID));
  });

  it('shows only the error toast when the clipboard write fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    writeText.mockRejectedValue(new Error('denied'));
    renderTable();

    fireEvent.click(await screen.findByText('10.0.0.5/24'), { detail: 1 });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to copy to clipboard'));
    await settle();
    expect(toast.success).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('opens the host over https on Ctrl-click and Meta-click without copying', async () => {
    const router = renderTable();
    const badge = await screen.findByText('10.0.0.5/24');

    fireEvent.click(badge, { detail: 1, ctrlKey: true });
    fireEvent.click(badge, { detail: 1, metaKey: true });

    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(2));
    await settle();
    expect(openSpy).toHaveBeenNthCalledWith(1, 'https://10.0.0.5', '_blank', 'noopener,noreferrer');
    expect(openSpy).toHaveBeenNthCalledWith(2, 'https://10.0.0.5', '_blank', 'noopener,noreferrer');
    expect(writeText).not.toHaveBeenCalled();
    expect(panelOf(router)).toBeUndefined();
  });

  it('brackets an IPv6 host on Ctrl-click', async () => {
    renderTable();

    fireEvent.click(await screen.findByText('2001:db8::5/64'), { detail: 1, ctrlKey: true });

    await waitFor(() => expect(openSpy).toHaveBeenCalledWith('https://[2001:db8::5]', '_blank', 'noopener,noreferrer'));
  });

  it('copies once and opens the IPAM page on double-click', async () => {
    const router = renderTable();
    const badge = await screen.findByText('10.0.0.5/24');

    fireEvent.click(badge, { detail: 1 });
    fireEvent.click(badge, { detail: 2 });
    fireEvent.dblClick(badge);

    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));
    await settle();
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`/ipam/ip-addresses/${IPV4_ID}$`)),
      '_blank',
      'noopener,noreferrer',
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(panelOf(router)).toBeUndefined();
  });

  it('does nothing on the badge while editing', async () => {
    renderTable();

    fireEvent.click(await screen.findByRole('button', { name: /Edit/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Save/ })).toBeInTheDocument());
    const badge = screen.getByText('10.0.0.5/24');
    fireEvent.click(badge, { detail: 1 });
    fireEvent.click(badge, { detail: 1, ctrlKey: true });
    fireEvent.click(badge, { detail: 1 });
    fireEvent.click(badge, { detail: 2 });
    fireEvent.dblClick(badge);
    await settle();

    expect(writeText).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });
});
