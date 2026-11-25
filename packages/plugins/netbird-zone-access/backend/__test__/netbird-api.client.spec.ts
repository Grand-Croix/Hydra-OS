import { HttpService } from '@nestjs/axios';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import axios, { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NetbirdZoneAccessConfig } from '../../schemas';
import { NetbirdApiClient, UpstreamHttpException } from '../netbird-api.client';

const CONFIG: NetbirdZoneAccessConfig = {
  apiBaseUrl: 'https://api.netbird.io',
  apiToken: 'token',
  sharedGroupBridges: 'Brokkr Bridges',
  sharedGroupSupport: 'Support Agents',
  mode: 'apply',
  adminOrganizationId: '',
};

function connectionError(code: string): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  return new AxiosError(code, code, config, {});
}

function serverError(status: number): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response: AxiosResponse = { status, statusText: '', data: {}, headers: {}, config };
  return new AxiosError(`HTTP ${status}`, 'ERR_BAD_RESPONSE', config, {}, response);
}

function rateLimited(retryAfter?: string): AxiosError {
  const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
  const response: AxiosResponse = {
    status: 429,
    statusText: 'Too Many Requests',
    data: { message: 'rate limit exceeded', code: 429 },
    headers: retryAfter === undefined ? {} : { 'retry-after': retryAfter },
    config,
  };
  return new AxiosError('HTTP 429', 'ERR_BAD_REQUEST', config, {}, response);
}

function httpError(status: number, data: unknown): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response: AxiosResponse = { status, statusText: '', data, headers: {}, config };
  return new AxiosError(`HTTP ${status}`, 'ERR_BAD_RESPONSE', config, {}, response);
}

describe('NetbirdApiClient.createSetupKey', () => {
  let request: ReturnType<typeof vi.fn>;
  let client: NetbirdApiClient;

  beforeEach(() => {
    request = vi.fn().mockReturnValue(of({ data: { id: 'sk-1', key: 'plaintext' } }));
    client = new NetbirdApiClient({ request } as never, CONFIG);
  });

  it('mints a single-use key that enrolls exactly one peer', async () => {
    await client.createSetupKey({ name: 'grant', expiresSeconds: 7200, autoGroups: ['grp-eph'] });

    const data = request.mock.calls[0]?.[0]?.data;
    expect(data.type).toBe('one-off');
    expect(data.usage_limit).toBe(1);
    expect(data.expires_in).toBe(7200);
    expect(data.auto_groups).toEqual(['grp-eph']);
  });

  it('mints a reusable key when the caller asks for more than one use', async () => {
    await client.createSetupKey({ name: 'fleet', expiresSeconds: 3600, autoGroups: ['grp-zone'], usageLimit: 3 });

    const data = request.mock.calls[0]?.[0]?.data;
    expect(data.type).toBe('reusable');
    expect(data.usage_limit).toBe(3);
  });

  it('omits ephemeral and allow_extra_dns_labels when the caller does not supply them', async () => {
    await client.createSetupKey({ name: 'grant', expiresSeconds: 7200, autoGroups: ['grp-eph'] });

    const data = request.mock.calls[0]?.[0]?.data;
    expect(data).not.toHaveProperty('ephemeral');
    expect(data).not.toHaveProperty('allow_extra_dns_labels');
  });

  it('forwards explicit ephemeral and allow_extra_dns_labels flags', async () => {
    await client.createSetupKey({
      name: 'bridge',
      expiresSeconds: 86400,
      autoGroups: ['grp-zone', 'grp-bridge', 'grp-shared-bridges'],
      ephemeral: false,
      allowExtraDnsLabels: true,
    });

    const data = request.mock.calls[0]?.[0]?.data;
    expect(data.ephemeral).toBe(false);
    expect(data.allow_extra_dns_labels).toBe(true);
    expect(data.auto_groups).toEqual(['grp-zone', 'grp-bridge', 'grp-shared-bridges']);
  });
});

describe('NetbirdApiClient.listGroups', () => {
  let request: ReturnType<typeof vi.fn>;
  let client: NetbirdApiClient;

  beforeEach(() => {
    request = vi.fn();
    client = new NetbirdApiClient({ request } as never, CONFIG);
  });

  it('accepts groups whose peers are objects, as the management API returns them', async () => {
    request.mockReturnValue(
      of({
        data: [
          {
            id: 'grp-bridges',
            name: 'Brokkr Bridges',
            peers_count: 2,
            issued: 'api',
            peers: [
              { id: 'peer-1', name: 'bridge-01', connected: true },
              { id: 'peer-2', name: 'bridge-02', connected: false },
            ],
          },
        ],
      }),
    );

    await expect(client.listGroups()).resolves.toEqual([
      expect.objectContaining({ id: 'grp-bridges', name: 'Brokkr Bridges' }),
    ]);
  });

  it('reads every peer with its hostname and overlay ip from one GET', async () => {
    request.mockReturnValue(
      of({
        data: [
          { id: 'peer-1', name: 'bridge-01', hostname: 'bridge-01', ip: '100.64.0.5', connected: true },
          { id: 'peer-2', name: 'laptop' },
        ],
      }),
    );

    await expect(client.listPeers()).resolves.toEqual([
      { id: 'peer-1', hostname: 'bridge-01', ip: '100.64.0.5' },
      { id: 'peer-2' },
    ]);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ method: 'GET', url: '/api/peers' }),
    );
  });

  it('accepts null peers and resources on an empty self-hosted group', async () => {
    request.mockReturnValue(of({ data: [{ id: 'grp-empty', name: 'Empty', peers: null, resources: null }] }));

    await expect(client.listGroups()).resolves.toEqual([expect.objectContaining({ id: 'grp-empty' })]);
  });

  it('accepts a router with null peer groups', async () => {
    request.mockReturnValue(of({ data: { id: 'router-1', network_id: 'net-1', peer_groups: null } }));

    await expect(client.createRouter('net-1', 'grp-1')).resolves.toEqual(expect.objectContaining({ id: 'router-1' }));
  });

  it('repoints a router with a PUT that carries the full router body', async () => {
    request.mockReturnValue(of({ data: { id: 'router-1', network_id: 'net-1', peer_groups: ['grp-2'] } }));

    await expect(client.updateRouter('net-1', 'router-1', 'grp-2')).resolves.toEqual(
      expect.objectContaining({ id: 'router-1', peer_groups: ['grp-2'] }),
    );
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'PUT',
        url: expect.stringContaining('/api/networks/net-1/routers/router-1'),
        data: { peer_groups: ['grp-2'], metric: 9999, masquerade: true, enabled: true },
      }),
    );
  });

  it('accepts policy rules whose endpoints are group objects', async () => {
    request.mockReturnValue(
      of({
        data: [
          {
            id: 'pol-1',
            name: 'p',
            enabled: true,
            rules: [{ action: 'accept', sources: [{ id: 'g-1', name: 'G' }], destinations: null }],
          },
        ],
      }),
    );

    await expect(client.listPolicies()).resolves.toEqual([expect.objectContaining({ id: 'pol-1' })]);
  });

  it('sends existing resources back when renaming a group so the PUT does not drop them', async () => {
    request.mockReturnValue(of({ data: { id: 'grp-1', name: 'New' } }));

    await client.updateGroup({ id: 'grp-1', resources: [{ id: 'res-1', type: 'subnet' }] }, 'New', ['peer-1']);

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'PUT',
        url: '/api/groups/grp-1',
        data: { name: 'New', peers: ['peer-1'], resources: [{ id: 'res-1', type: 'subnet' }] },
      }),
    );
  });
});

describe('NetbirdApiClient.listNetworkResources', () => {
  let request: ReturnType<typeof vi.fn>;
  let client: NetbirdApiClient;

  beforeEach(() => {
    request = vi.fn();
    client = new NetbirdApiClient({ request } as never, CONFIG);
  });

  it('accepts a resource whose groups are objects, as the management API returns them', async () => {
    request.mockReturnValue(
      of({
        data: [
          {
            id: 'res-1',
            name: '(a1b2c3) Management',
            address: '10.0.0.0/24',
            groups: [{ id: 'g-1', name: 'G', peers_count: 1 }],
          },
        ],
      }),
    );

    await expect(client.listNetworkResources('net-1')).resolves.toEqual([
      expect.objectContaining({ id: 'res-1', address: '10.0.0.0/24', groups: [{ id: 'g-1' }] }),
    ]);
  });

  it('accepts a resource with null groups and no name', async () => {
    request.mockReturnValue(of({ data: [{ id: 'res-2', address: '10.0.1.0/24', groups: null }] }));

    await expect(client.listNetworkResources('net-1')).resolves.toEqual([
      expect.objectContaining({ id: 'res-2', groups: null }),
    ]);
  });

  it('returns an empty list when NetBird answers null for a network with no resources', async () => {
    request.mockReturnValue(of({ data: null }));

    await expect(client.listNetworkResources('net-1')).resolves.toEqual([]);
  });
});

describe('NetbirdApiClient.listRouters', () => {
  it('returns an empty list when NetBird answers null for a network with no routers', async () => {
    const request = vi.fn().mockReturnValue(of({ data: null }));
    const client = new NetbirdApiClient({ request } as never, CONFIG);

    await expect(client.listRouters('net-1')).resolves.toEqual([]);
    expect(request.mock.calls[0]?.[0]?.url).toBe('/api/networks/net-1/routers');
  });
});

describe('NetbirdApiClient.getGroup', () => {
  it('reads one group with its peers and resources', async () => {
    const request = vi
      .fn()
      .mockReturnValue(
        of({ data: { id: 'g-1', name: 'G', peers: [{ id: 'p-1' }], resources: [{ id: 'r-1', type: 'subnet' }] } }),
      );
    const client = new NetbirdApiClient({ request } as never, CONFIG);

    await expect(client.getGroup('g-1')).resolves.toEqual({
      id: 'g-1',
      name: 'G',
      peers: [{ id: 'p-1' }],
      resources: [{ id: 'r-1', type: 'subnet' }],
    });
    expect(request.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ method: 'GET', url: '/api/groups/g-1' }));
  });
});

describe('NetbirdApiClient.getPolicy', () => {
  it('reads one policy with its rules, as the support policy read-back needs it', async () => {
    const sent: InternalAxiosRequestConfig[] = [];
    const policy = {
      id: 'pol-1',
      name: 'p',
      enabled: true,
      rules: [{ sources: [{ id: 'grp-support', name: 'Support Agents' }], destinations: [{ id: 'g-zone' }] }],
    };
    const http = new HttpService(
      axios.create({
        adapter: async (config) => {
          sent.push(config);
          return { data: policy, status: 200, statusText: 'OK', headers: {}, config };
        },
      }),
    );

    await expect(new NetbirdApiClient(http, CONFIG).getPolicy('pol-1')).resolves.toEqual({
      id: 'pol-1',
      name: 'p',
      enabled: true,
      rules: [{ sources: [{ id: 'grp-support' }], destinations: [{ id: 'g-zone' }] }],
    });
    expect(sent.map((config) => [config.method, config.url])).toEqual([['get', '/api/policies/pol-1']]);
  });
});

describe('NetbirdApiClient.updateNetworkResource', () => {
  it('sends the whole resource spec on the PUT', async () => {
    const request = vi.fn().mockReturnValue(of({ data: { id: 'r-1', address: '10.0.0.0/24' } }));
    const client = new NetbirdApiClient({ request } as never, CONFIG);

    await client.updateNetworkResource('net-1', 'r-1', {
      name: 'a1b2c3-mgmt-10.0.0.0/24',
      description: 'bmc',
      address: '10.0.0.0/24',
      enabled: false,
      groups: ['g-1'],
    });

    expect(request.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        method: 'PUT',
        url: '/api/networks/net-1/resources/r-1',
        data: {
          name: 'a1b2c3-mgmt-10.0.0.0/24',
          description: 'bmc',
          address: '10.0.0.0/24',
          enabled: false,
          groups: ['g-1'],
        },
      }),
    );
  });
});

describe('NetbirdApiClient retry policy', () => {
  let request: ReturnType<typeof vi.fn>;
  let client: NetbirdApiClient;

  beforeEach(() => {
    vi.useFakeTimers();
    request = vi.fn();
    client = new NetbirdApiClient({ request } as never, CONFIG);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not retry POST creates on response timeout', async () => {
    request.mockReturnValue(throwError(() => connectionError('ECONNABORTED')));

    await expect(client.createGroup('Brokkr Zone (a1b2c3) - zone-a')).rejects.toBeDefined();

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not retry POST creates on 5xx', async () => {
    request.mockReturnValue(throwError(() => serverError(503)));

    await expect(client.createSetupKey({ name: 'k', expiresSeconds: 60, autoGroups: [] })).rejects.toBeDefined();

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('retries GET reads on transient errors', async () => {
    request.mockReturnValueOnce(throwError(() => connectionError('ETIMEDOUT'))).mockReturnValueOnce(of({ data: [] }));

    const promise = client.listGroups();
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toEqual([]);

    expect(request).toHaveBeenCalledTimes(2);
  });

  it('retries DELETE on transient errors', async () => {
    request.mockReturnValueOnce(throwError(() => serverError(502))).mockReturnValueOnce(of({ data: {} }));

    const promise = client.deleteGroup('grp-1');
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeUndefined();

    expect(request).toHaveBeenCalledTimes(2);
  });

  it('retries a rate-limited POST with no Retry-After after two, then four seconds', async () => {
    request
      .mockReturnValueOnce(throwError(() => rateLimited()))
      .mockReturnValueOnce(throwError(() => rateLimited()))
      .mockReturnValueOnce(of({ data: { id: 'grp-1', name: 'g' } }));

    const promise = client.createGroup('g');
    await vi.advanceTimersByTimeAsync(1_999);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);

    await expect(promise).resolves.toEqual({ id: 'grp-1', name: 'g' });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('caps the rate-limit backoff at ten seconds and gives up after five attempts', async () => {
    request.mockReturnValue(throwError(() => rateLimited()));

    const failure = expect(client.deleteGroup('grp-1')).rejects.toMatchObject({ upstreamStatus: 429 });
    await vi.advanceTimersByTimeAsync(23_999);
    expect(request).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);

    await failure;
    expect(request).toHaveBeenCalledTimes(5);
  });

  it('waits the seconds a Retry-After header names', async () => {
    request.mockReturnValueOnce(throwError(() => rateLimited('7'))).mockReturnValueOnce(of({ data: [] }));

    const promise = client.listGroups();
    await vi.advanceTimersByTimeAsync(6_999);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(promise).resolves.toEqual([]);
  });

  it('waits until the date a Retry-After header names', async () => {
    vi.setSystemTime(new Date('2026-11-13T00:00:00Z'));
    request
      .mockReturnValueOnce(throwError(() => rateLimited('Fri, 13 Nov 2026 00:00:03 GMT')))
      .mockReturnValueOnce(of({ data: [] }));

    const promise = client.listPeers();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(promise).resolves.toEqual([]);
  });

  it('surfaces a 429 whose Retry-After is over a minute without waiting', async () => {
    request.mockReturnValue(throwError(() => rateLimited('3600')));

    await expect(client.createPolicy({ name: 'p', enabled: true, rules: [] })).rejects.toMatchObject({
      upstreamStatus: 429,
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('NetbirdApiClient in plan mode', () => {
  let sent: InternalAxiosRequestConfig[];
  let client: NetbirdApiClient;

  beforeEach(() => {
    sent = [];
    const http = new HttpService(
      axios.create({
        adapter: async (config) => {
          sent.push(config);
          return { data: [], status: 200, statusText: 'OK', headers: {}, config };
        },
      }),
    );
    client = new NetbirdApiClient(http, { ...CONFIG, mode: 'plan' });
  });

  it('still reads', async () => {
    await expect(client.listGroups()).resolves.toEqual([]);

    expect(sent.map((config) => [config.method, config.url])).toEqual([['get', '/api/groups']]);
  });

  it.each([
    ['POST', (c: NetbirdApiClient) => c.createGroup('Brokkr Zone (a1b2c3) - zone-a')],
    ['POST', (c: NetbirdApiClient) => c.createSetupKey({ name: 'k', expiresSeconds: 86_400, autoGroups: ['g'] })],
    ['PUT', (c: NetbirdApiClient) => c.updateGroup({ id: 'grp-1', resources: [] }, 'g', ['peer-1'])],
    ['PUT', (c: NetbirdApiClient) => c.updateRouter('net-1', 'router-1', 'grp-1')],
    ['DELETE', (c: NetbirdApiClient) => c.deleteGroup('grp-1')],
    ['DELETE', (c: NetbirdApiClient) => c.deleteSetupKey('sk-1')],
  ])('refuses a %s before it leaves the process', async (verb, write) => {
    const refused = write(client);

    await expect(refused).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(refused).rejects.toThrow(`NetBird ${verb} /api/`);
    expect(sent).toEqual([]);
  });
});

describe('NetbirdApiClient missing-resource mapping', () => {
  let request: ReturnType<typeof vi.fn>;
  let client: NetbirdApiClient;

  beforeEach(() => {
    request = vi.fn();
    client = new NetbirdApiClient({ request } as never, CONFIG);
  });

  it('maps a 404 delete to NotFoundException so teardown stays idempotent', async () => {
    request.mockReturnValue(throwError(() => httpError(404, { message: 'not found' })));

    await expect(client.deleteNetwork('net-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps a 400 whose body says the group is not found to NotFoundException', async () => {
    // Live NetBird returns HTTP 400 { message: "group: <id> not found", code: 400 } for a missing group.
    request.mockReturnValue(throwError(() => httpError(400, { message: 'group: grp-1 not found', code: 400 })));

    await expect(client.deleteGroup('grp-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps a body with code 404 to NotFoundException regardless of status', async () => {
    request.mockReturnValue(throwError(() => httpError(400, { code: 404 })));

    await expect(client.deletePolicy('pol-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not treat an unrelated 400 as not-found', async () => {
    request.mockReturnValue(throwError(() => httpError(400, { message: 'invalid request', code: 400 })));

    await expect(client.deleteGroup('grp-1')).rejects.not.toBeInstanceOf(NotFoundException);
  });

  it('surfaces the NetBird message and status of a 422 as an UpstreamHttpException', async () => {
    request.mockReturnValue(throwError(() => httpError(422, { message: 'resource name already exists', code: 422 })));

    const failure = client.createNetworkResource('net-1', 'dup', '10.0.0.0/24', []);

    await expect(failure).rejects.toBeInstanceOf(UpstreamHttpException);
    await expect(failure).rejects.toMatchObject({
      upstreamStatus: 422,
      message: expect.stringContaining('already exists'),
    });
  });

  it('keeps the generic error when the body carries no message', async () => {
    request.mockReturnValue(throwError(() => serverError(502)));
    vi.useFakeTimers();
    const failure = expect(client.createGroup('x')).rejects.not.toBeInstanceOf(UpstreamHttpException);
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    await failure;
  });
});
