import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DerivedServingCard,
  formatExpiry,
  IpRangesCard,
  PrefixDhcpLeasesCard,
  ReservationsCard,
} from '../prefix-dhcp-cards';
import { fakeDhcpApi, ipRangeFixture, leaseFixture, renderWithDhcp, reservationFixture } from './fake-dhcp-api';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('formatExpiry', () => {
  it('formats the remaining time at second, minute and hour scale', () => {
    expect(formatExpiry(100, 100)).toBe('expired');
    expect(formatExpiry(130, 100)).toBe('in 30s');
    expect(formatExpiry(400, 100)).toBe('in 5m');
    expect(formatExpiry(7300, 100)).toBe('in 2h');
  });
});

describe('DerivedServingCard', () => {
  it('shows the derived next server and DNS servers', async () => {
    renderWithDhcp(
      <DerivedServingCard prefixId="p1" />,
      fakeDhcpApi({
        serving: vi.fn().mockResolvedValue({ nextServer: '10.0.0.2', dnsServers: ['10.0.0.3', '10.0.0.4'] }),
      }),
    );

    expect(await screen.findByText('10.0.0.2')).toBeInTheDocument();
    expect(screen.getByText('10.0.0.3, 10.0.0.4')).toBeInTheDocument();
  });

  it('shows placeholders when nothing was derived', async () => {
    renderWithDhcp(
      <DerivedServingCard prefixId="p1" />,
      fakeDhcpApi({ serving: vi.fn().mockResolvedValue({ nextServer: null, dnsServers: [] }) }),
    );

    expect(await screen.findAllByText('--')).toHaveLength(2);
  });

  it('shows the failure copy when the load fails', async () => {
    renderWithDhcp(
      <DerivedServingCard prefixId="p1" />,
      fakeDhcpApi({ serving: vi.fn().mockRejectedValue({ status: 500 }) }),
    );

    expect(await screen.findByText('Failed to load serving info.')).toBeInTheDocument();
  });
});

describe('IpRangesCard', () => {
  it('lists the ranges with a link to manage them in IPAM', async () => {
    renderWithDhcp(
      <IpRangesCard prefixId="p1" />,
      fakeDhcpApi({ ipRanges: vi.fn().mockResolvedValue([ipRangeFixture()]) }),
    );

    expect(await screen.findByText('10.0.0.100')).toBeInTheDocument();
    expect(screen.getByText('DHCP pool')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Manage in IPAM/ })).toHaveAttribute('href', '/prefixes/p1');
  });

  it('hides the IPAM link when the app has no IPAM page', async () => {
    const api = fakeDhcpApi({ ipRanges: vi.fn().mockResolvedValue([]) });
    api.hrefs.prefixIpam = () => null;
    renderWithDhcp(<IpRangesCard prefixId="p1" />, api);

    expect(await screen.findByText('No IP ranges defined for this prefix.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the failure copy when the load fails', async () => {
    renderWithDhcp(
      <IpRangesCard prefixId="p1" />,
      fakeDhcpApi({ ipRanges: vi.fn().mockRejectedValue({ status: 500 }) }),
    );

    expect(await screen.findByText('Failed to load IP ranges.')).toBeInTheDocument();
  });
});

describe('ReservationsCard', () => {
  it('links each reservation to its device and interface', async () => {
    renderWithDhcp(
      <ReservationsCard prefixId="p1" />,
      fakeDhcpApi({ reservations: vi.fn().mockResolvedValue([reservationFixture]) }),
    );

    expect(await screen.findByText('aa:bb:cc:dd:ee:01')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Device' })).toHaveAttribute(
      'href',
      `/servers/${reservationFixture.deviceId}`,
    );
    expect(screen.getByRole('link', { name: 'Interface' })).toHaveAttribute(
      'href',
      `/interfaces/${reservationFixture.interfaceId}`,
    );
  });

  it('omits the links the app has no page for', async () => {
    const api = fakeDhcpApi({ reservations: vi.fn().mockResolvedValue([reservationFixture]) });
    api.hrefs.interface = () => null;
    renderWithDhcp(<ReservationsCard prefixId="p1" />, api);

    expect(await screen.findByRole('link', { name: 'Device' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Interface' })).not.toBeInTheDocument();
  });

  it('shows the failure copy when the load fails', async () => {
    renderWithDhcp(
      <ReservationsCard prefixId="p1" />,
      fakeDhcpApi({ reservations: vi.fn().mockRejectedValue({ status: 500 }) }),
    );

    expect(await screen.findByText('Failed to load reservations.')).toBeInTheDocument();
  });
});

describe('PrefixDhcpLeasesCard', () => {
  it('lists the active leases', async () => {
    renderWithDhcp(
      <PrefixDhcpLeasesCard prefixId="p1" zoneId="z1" canEdit />,
      fakeDhcpApi({ leases: vi.fn().mockResolvedValue([leaseFixture]) }),
    );

    expect(await screen.findByText('10.0.0.5')).toBeInTheDocument();
    expect(screen.getByText('node-1')).toBeInTheDocument();
  });

  it('shows the failure copy when the load fails', async () => {
    renderWithDhcp(
      <PrefixDhcpLeasesCard prefixId="p1" zoneId="z1" canEdit />,
      fakeDhcpApi({ leases: vi.fn().mockRejectedValue({ status: 500 }) }),
    );

    expect(await screen.findByText(/load DHCP leases/)).toBeInTheDocument();
  });

  it('offers no revoke action when the app cannot revoke', async () => {
    renderWithDhcp(
      <PrefixDhcpLeasesCard prefixId="p1" zoneId="z1" canEdit />,
      fakeDhcpApi({ leases: vi.fn().mockResolvedValue([leaseFixture]) }),
    );

    await screen.findByText('10.0.0.5');
    expect(screen.queryByRole('button', { name: /Revoke/ })).not.toBeInTheDocument();
  });

  it('offers no revoke action when the caller cannot edit', async () => {
    renderWithDhcp(
      <PrefixDhcpLeasesCard prefixId="p1" zoneId="z1" canEdit={false} />,
      fakeDhcpApi({ leases: vi.fn().mockResolvedValue([leaseFixture]), revokeLease: vi.fn() }),
    );

    await screen.findByText('10.0.0.5');
    expect(screen.queryByRole('button', { name: /Revoke/ })).not.toBeInTheDocument();
  });

  it('revokes the lease in the prefix zone after confirmation', async () => {
    const revokeLease = vi.fn().mockResolvedValue(leaseFixture);
    renderWithDhcp(
      <PrefixDhcpLeasesCard prefixId="p1" zoneId="z1" canEdit />,
      fakeDhcpApi({ leases: vi.fn().mockResolvedValue([leaseFixture]), revokeLease }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Revoke lease 10.0.0.5' }));
    expect(revokeLease).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));

    await waitFor(() => expect(revokeLease).toHaveBeenCalledWith('z1', '10.0.0.5'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lease on 10.0.0.5 revoked'));
  });

  it('keeps the dialog open with the error when the revoke fails', async () => {
    renderWithDhcp(
      <PrefixDhcpLeasesCard prefixId="p1" zoneId="z1" canEdit />,
      fakeDhcpApi({
        leases: vi.fn().mockResolvedValue([leaseFixture]),
        revokeLease: vi.fn().mockRejectedValue(new Error('lease store down')),
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Revoke lease 10.0.0.5' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));

    expect(await screen.findByText('lease store down')).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
