import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NetrisConfig } from '../../schemas';
import { NetrisClient } from '../netris-client';

const cfg: NetrisConfig = {
  apiUrl: 'http://netris.test',
  username: 'u',
  password: 'p',
  allocationCidr: '172.16.0.0/12',
  subnetCidr: '172.16.0.0/21',
  gatewayIp: '172.16.0.1',
};

function authResponse(cookie = 'sid-1') {
  return {
    ok: true,
    status: 200,
    text: async () => '',
    headers: {
      get: (h: string) => (h.toLowerCase() === 'set-cookie' ? `connect.sid=${cookie}; Path=/; HttpOnly` : null),
    },
  };
}
function jsonResponse(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body), headers: { get: () => null } };
}
function errorResponse(status: number) {
  return { ok: false, status, text: async () => 'error body', headers: { get: () => null } };
}

describe('NetrisClient', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('reports enabled only when credentials are set', () => {
    expect(new NetrisClient(cfg).enabled).toBe(true);
    expect(new NetrisClient({ ...cfg, password: '' }).enabled).toBe(false);
  });

  it('authenticates, then sends the request with the captured session cookie', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse('sid-1'))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 1, name: 'S-1' }] }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await new NetrisClient(cfg).getSites();
    expect(result.data).toEqual([{ id: 1, name: 'S-1' }]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('http://netris.test/api/auth');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][0]).toBe('http://netris.test/api/v2/sites');
    expect(fetchMock.mock.calls[1][1].headers.Cookie).toBe('connect.sid=sid-1');
  });

  it('repeats array query params (qs arrayFormat=repeat parity)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse())
      .mockResolvedValueOnce(jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await new NetrisClient(cfg).getPorts({ filterBySites: [1, 2] });
    const url = fetchMock.mock.calls[1][0] as string;
    expect(url).toContain('filterBySites=1');
    expect(url).toContain('filterBySites=2');
  });

  it('re-authenticates and retries once on 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse('sid-1'))
      .mockResolvedValueOnce(errorResponse(401))
      .mockResolvedValueOnce(authResponse('sid-2'))
      .mockResolvedValueOnce(jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await new NetrisClient(cfg).getSites();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[3][1].headers.Cookie).toBe('connect.sid=sid-2');
  });

  it('throws on a non-401 error response', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(authResponse()).mockResolvedValueOnce(errorResponse(500));
    vi.stubGlobal('fetch', fetchMock);
    await expect(new NetrisClient(cfg).getSites()).rejects.toThrow(/500/);
  });

  // resetDeviceVnet's unassign-resume call hits the controller's real envelope: data is one bare object
  // (not the list endpoint's array) with null errors/macAddress/asn and a null-field nos object.
  it('parses getHardwareById from the controller single-object hardware envelope', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse('sid-1'))
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            id: 42,
            name: 'bossrig-x-server',
            description: '',
            type: 'server',
            status: 'active',
            nos: { id: null, name: null, tag: null },
            mainAddress: '192.0.2.10',
            mgmtAddress: '192.0.2.11',
            macAddress: null,
            portCount: 2,
            asn: null,
            tenant: { id: 1, name: 't' },
            site: { id: 1, name: 's' },
            profile: null,
            links: [],
            sgFlavor: null,
            sgRole: null,
            srvRole: null,
            createdDate: 1,
            modifiedDate: 2,
            tags: ['iface.eth9=default-v-net'],
          },
          errors: null,
          message: 'OK',
          isSuccess: true,
          meta: { apiVersion: 'v2', statusCode: 200 },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await new NetrisClient(cfg).getHardwareById(42);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].id).toBe(42);
    expect(result.data[0].tags).toEqual(['iface.eth9=default-v-net']);
  });

  // The prod controller's subnet list carries no createdDate/modifiedDate and extra fields (tags, fullName,
  // hostsExist); ensureZoneSite PUTs the parsed subnet back, so those fields must survive the parse.
  it('parses a controller subnet with no dates and keeps the fields the schema does not list', async () => {
    const controllerSubnet = {
      id: 5,
      vpc: { id: 7, name: 'vpc-7', isDefault: false, isSystem: false },
      parentID: 4,
      allocationID: 4,
      name: 'subnet-7',
      fullName: 'subnet-7 (172.16.0.0/21)',
      description: '',
      tenant: { id: 7, name: 't-7' },
      sites: [{ id: 1, name: 'S-1' }],
      ipFamily: 'ipv4',
      purpose: 'common',
      readonly: '',
      prefix: '172.16.0.0/21',
      subnet: { prefix: '172.16.0.0', length: 21 },
      defaultGateway: '172.16.0.1',
      type: 'subnet',
      globalRouting: false,
      children: [],
      hostsExist: true,
      tags: ['keep-me'],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          data: [controllerSubnet],
          errors: null,
          message: 'OK',
          isSuccess: true,
          meta: { apiVersion: 'v2', statusCode: 200 },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await new NetrisClient(cfg).getSubnets({ filterByVpc: 7 });
    expect(result.data[0]).toEqual(controllerSubnet);
  });

  // The VNet assign/reset PUTs `{ ...hardware, tags }` back; fields the schema does not list must survive.
  it('keeps hardware fields the schema does not list, for the server update round trip', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            id: 42,
            name: 'server-42',
            description: '',
            type: 'server',
            status: 'active',
            nos: { id: null, name: null, tag: null },
            mainAddress: '192.0.2.10',
            mgmtAddress: '192.0.2.11',
            macAddress: null,
            portCount: 2,
            asn: null,
            tenant: { id: 1, name: 't' },
            site: { id: 1, name: 's' },
            profile: null,
            links: [],
            sgFlavor: null,
            sgRole: null,
            srvRole: null,
            tags: ['iface.eth9=default-v-net'],
            customData: '{"keep":true}',
            maintenanceMode: false,
          },
          errors: null,
          message: 'OK',
          isSuccess: true,
          meta: { apiVersion: 'v2', statusCode: 200 },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const [hardware] = (await new NetrisClient(cfg).getHardwareById(42)).data;
    expect(hardware).toMatchObject({ customData: '{"keep":true}', maintenanceMode: false });
  });

  it('normalizes createVnet list payloads to a single data object', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse('sid-1'))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 88, name: 'vnet-1' }] }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await new NetrisClient(cfg).createVnet({
      name: 'vnet-1',
      vpc: { id: 10, name: 'vpc-1' },
      tenant: { id: 20, name: 'tenant-1' },
      sites: [{ id: 30, name: 'site-1' }],
      state: 'active',
      gateways: [{ prefix: '172.16.0.1/21' }],
      vlan: 'auto',
      tags: [],
      portTags: [{ name: 'vnet-1', accessMode: true }],
    });

    expect(result.data?.id).toBe(88);
  });

  it("reads the allocation id from the controller's data envelope", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse('sid-1'))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 42 } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await new NetrisClient(cfg).createAllocation({
      name: 'Default Allocation',
      prefix: '172.16.0.0/12',
      vpc: { id: 1, name: 'vpc-1' },
      tenant: { id: 2, name: 'tenant-1' },
    });

    expect(fetchMock.mock.calls[1][0]).toBe('http://netris.test/api/v2/ipam/allocation');
    expect(result.data?.id).toBe(42);
  });

  it('rejects an allocation envelope whose nested id is not a number', async () => {
    // A bare { id } body parses under old and new schemas alike (passthrough); only the fixed
    // schema validates data.id's type, so this is what actually discriminates the two.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authResponse('sid-1'))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'not-a-number' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      new NetrisClient(cfg).createAllocation({
        name: 'Default Allocation',
        prefix: '172.16.0.0/12',
        vpc: { id: 1, name: 'vpc-1' },
        tenant: { id: 2, name: 'tenant-1' },
      }),
    ).rejects.toThrow();
  });
});
