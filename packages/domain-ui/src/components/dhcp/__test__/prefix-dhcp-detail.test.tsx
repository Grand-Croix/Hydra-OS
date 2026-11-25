import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { IpamPrefix } from '@repo/api-client';

import { isPrefixLoadError, prefixBelongsToZone, PrefixDhcpDetail } from '../prefix-dhcp-detail';
import { authoritativeConfig, fakeDhcpApi, prefixFixture, renderWithDhcp } from './fake-dhcp-api';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

afterEach(cleanup);

describe('prefixBelongsToZone (zone-ownership URL guard)', () => {
  it('is true only when the prefix zone exactly matches the URL zone', () => {
    expect(prefixBelongsToZone('zone-1', 'zone-1')).toBe(true);
  });

  it('is false when the prefix belongs to a different zone (cross-zone access blocked)', () => {
    expect(prefixBelongsToZone('zone-2', 'zone-1')).toBe(false);
  });

  it('is false for a zoneless prefix (null never belongs to a URL zone)', () => {
    expect(prefixBelongsToZone(null, 'zone-1')).toBe(false);
  });
});

// Errors are shaped as ts-rest's react-query v5 hooks throw them: the whole non-2xx response.
const errorResponse = (status: number) => ({ status, body: { message: 'x' }, headers: new Headers() });

describe('isPrefixLoadError (distinguish load failure from not-found)', () => {
  it('is false for a thrown 404 response (genuine not-found renders "Prefix not found.")', () => {
    expect(isPrefixLoadError(errorResponse(404), true)).toBe(false);
  });

  it('is true for any other thrown error response (e.g. 400, 401, 500)', () => {
    expect(isPrefixLoadError(errorResponse(400), true)).toBe(true);
    expect(isPrefixLoadError(errorResponse(401), true)).toBe(true);
    expect(isPrefixLoadError(errorResponse(500), true)).toBe(true);
  });

  it('is true on a network/transport failure (an Error with no status)', () => {
    expect(isPrefixLoadError(new TypeError('Failed to fetch'), true)).toBe(true);
  });

  it('is false while loading or after a 200 (no error)', () => {
    expect(isPrefixLoadError(undefined, false)).toBe(false);
  });
});

describe('PrefixDhcpDetail', () => {
  const api = (prefix: () => Promise<IpamPrefix>) =>
    fakeDhcpApi({
      prefix: vi.fn(prefix),
      prefixConfig: vi.fn().mockResolvedValue(authoritativeConfig),
      serving: vi.fn().mockResolvedValue({ nextServer: '10.0.0.2', dnsServers: [] }),
      ipRanges: vi.fn().mockResolvedValue([]),
      reservations: vi.fn().mockResolvedValue([]),
      leases: vi.fn().mockResolvedValue([]),
    });

  it('renders the DHCP cards for a prefix in the URL zone', async () => {
    renderWithDhcp(
      <PrefixDhcpDetail zoneId="z1" prefixId="p1" canEdit />,
      api(() => Promise.resolve(prefixFixture('z1'))),
    );

    expect(await screen.findByText('10.0.0.0/24')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zone' })).toHaveAttribute('href', '/zones/z1');
    expect(await screen.findByText('Derived Serving Info')).toBeInTheDocument();
    expect(await screen.findByText('DHCP Leases')).toBeInTheDocument();
  });

  it('shows not-found and no DHCP cards for a prefix of another zone', async () => {
    const dhcp = api(() => Promise.resolve(prefixFixture('z2')));
    renderWithDhcp(<PrefixDhcpDetail zoneId="z1" prefixId="p1" canEdit />, dhcp);

    expect(await screen.findByText('Prefix not found.')).toBeInTheDocument();
    expect(dhcp.prefixConfig).not.toHaveBeenCalled();
  });

  it('shows not-found when the prefix lookup 404s', async () => {
    renderWithDhcp(
      <PrefixDhcpDetail zoneId="z1" prefixId="p1" canEdit />,
      api(() => Promise.reject(errorResponse(404))),
    );

    expect(await screen.findByText('Prefix not found.')).toBeInTheDocument();
  });

  it('shows the load failure copy for any other error', async () => {
    renderWithDhcp(
      <PrefixDhcpDetail zoneId="z1" prefixId="p1" canEdit />,
      api(() => Promise.reject(errorResponse(500))),
    );

    expect(await screen.findByText('Failed to load this prefix. Try refreshing the page.')).toBeInTheDocument();
  });

  it('omits the zone breadcrumb link when the app has no zone page', async () => {
    const dhcp = api(() => Promise.resolve(prefixFixture('z1')));
    dhcp.hrefs.zone = () => null;
    renderWithDhcp(<PrefixDhcpDetail zoneId="z1" prefixId="p1" canEdit />, dhcp);

    expect(await screen.findByText('10.0.0.0/24')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Zone' })).not.toBeInTheDocument();
  });
});
