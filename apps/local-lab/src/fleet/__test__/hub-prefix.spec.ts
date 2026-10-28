import { describe, expect, it, vi } from 'vitest';

import { contract } from '@repo/api-client';
import {
  bootReadinessPath,
  dhcpConfigPath,
  PREFIXES_PATH,
  prefixListPagePath,
  prefixPath,
  readAllHubPrefixes,
} from '../hub-prefix';

const PREFIX_ID = '11111111-1111-4111-8111-111111111111';

describe('hub prefix paths', () => {
  it('PREFIXES_PATH is the contract listPrefixes path', () => {
    expect(PREFIXES_PATH).toBe(contract.listPrefixes.path);
    expect(PREFIXES_PATH).toBe('/api/v1/ipam/prefixes');
  });

  it('dhcpConfigPath inserts the prefix id into the contract path', () => {
    expect(dhcpConfigPath(PREFIX_ID)).toBe(`/api/v1/ipam/prefixes/${PREFIX_ID}/dhcp/config`);
  });

  it('prefixPath inserts the prefix id into the contract path', () => {
    expect(prefixPath(PREFIX_ID)).toBe(`/api/v1/ipam/prefixes/${PREFIX_ID}`);
  });

  it('bootReadinessPath carries the mac and adds a bmc address only when one is known', () => {
    expect(bootReadinessPath(PREFIX_ID, { mac: 'aa:bb:cc:dd:ee:01', bmcAddress: null })).toBe(
      `/api/v1/ipam/prefixes/${PREFIX_ID}/boot-readiness?mac=aa%3Abb%3Acc%3Add%3Aee%3A01`,
    );
    expect(bootReadinessPath(PREFIX_ID, { mac: 'aa:bb:cc:dd:ee:01', bmcAddress: '10.10.0.5' })).toBe(
      `/api/v1/ipam/prefixes/${PREFIX_ID}/boot-readiness?mac=aa%3Abb%3Acc%3Add%3Aee%3A01&bmcAddress=10.10.0.5`,
    );
  });
});

describe('readAllHubPrefixes', () => {
  const prefix = (id: string) => ({ id, prefix: '10.0.0.0/24', role: null, zoneId: null });
  const pageOf = (page: number, totalPages: number, ids: string[]) => ({
    code: 200,
    body: { data: ids.map(prefix), meta: { page, pageSize: 100, totalItems: ids.length, totalPages } },
  });

  it('walks every page of the paginated list', async () => {
    const get = vi.fn((path: string) =>
      Promise.resolve(
        path === prefixListPagePath(1)
          ? pageOf(1, 2, [PREFIX_ID])
          : pageOf(2, 2, ['22222222-2222-4222-8222-222222222222']),
      ),
    );

    const read = await readAllHubPrefixes(get);

    expect(get.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/ipam/prefixes?page=1&pageSize=100',
      '/api/v1/ipam/prefixes?page=2&pageSize=100',
    ]);
    expect(read).toEqual({ prefixes: [prefix(PREFIX_ID), prefix('22222222-2222-4222-8222-222222222222')] });
  });

  it('stops at the first page that fails and returns its answer', async () => {
    const failed = { code: 500, body: { message: 'boom' } };

    await expect(readAllHubPrefixes(() => Promise.resolve(failed))).resolves.toEqual({ failed });
  });

  it('stops after an empty first page', async () => {
    const get = vi.fn(() => Promise.resolve(pageOf(1, 0, [])));

    await expect(readAllHubPrefixes(get)).resolves.toEqual({ prefixes: [] });
    expect(get).toHaveBeenCalledTimes(1);
  });
});
