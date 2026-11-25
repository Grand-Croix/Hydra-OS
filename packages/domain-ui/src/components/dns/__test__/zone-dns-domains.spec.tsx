// Edits a manual DNS record through the zone DNS domains card against a fake DnsApi.
import type { DnsDomain, DnsRecord } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DnsApi } from '../dns-api';
import { DnsApiProvider } from '../dns-api';
import { ZoneDnsDomains } from '../zone-dns-domains';

const DOMAIN: DnsDomain = {
  id: 'dom-1',
  name: 'lab',
  type: 'FORWARD',
  zoneId: 'zone-1',
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
};

const RECORD: DnsRecord = {
  id: 'rec-1',
  name: 'www',
  type: 'A',
  value: '10.0.0.5',
  source: 'MANUAL',
  ttlOverride: 300,
  domainId: 'dom-1',
  deviceId: null,
  deviceRole: null,
  ipAddressId: null,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
};

function fakeApi(): DnsApi {
  return {
    config: vi.fn(),
    updateConfig: vi.fn(),
    domains: vi.fn().mockResolvedValue([DOMAIN]),
    createDomain: vi.fn(),
    updateDomain: vi.fn(),
    deleteDomain: vi.fn(),
    records: vi.fn().mockResolvedValue([RECORD]),
    createRecord: vi.fn(),
    updateRecord: vi.fn().mockResolvedValue(RECORD),
    deleteRecord: vi.fn(),
    hrefs: { server: () => null },
  };
}

describe('ZoneDnsDomains record edit', () => {
  it('clearing the TTL override sends null', async () => {
    const api = fakeApi();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DnsApiProvider api={api}>
          <ZoneDnsDomains zoneId="zone-1" />
        </DnsApiProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByText('lab'));
    const recordRow = (await screen.findByText('www')).closest('tr');
    if (!recordRow) throw new Error('record row not rendered');
    fireEvent.click(within(recordRow).getByRole('button'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    fireEvent.change(await screen.findByLabelText('TTL Override'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(api.updateRecord).toHaveBeenCalledWith('zone-1', 'dom-1', 'rec-1', {
        name: 'www',
        value: '10.0.0.5',
        ttlOverride: null,
      }),
    );
  });
});
