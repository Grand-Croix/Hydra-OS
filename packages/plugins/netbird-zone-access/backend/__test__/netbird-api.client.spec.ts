import { NotFoundException } from '@nestjs/common';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NetbirdZoneAccessConfig } from '../../schemas';
import { NetbirdApiClient } from '../netbird-api.client';

const CONFIG: NetbirdZoneAccessConfig = {
  apiBaseUrl: 'https://api.netbird.io',
  apiToken: 'token',
  sharedGroupBridges: 'Brokkr Bridges',
  sharedGroupSupport: 'Support Agents',
  sharedGroupHosts: 'Marketplace Hosts',
  sharedGroupHydraAdmins: 'Hydra-Admins',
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

  it('accepts null peers and resources on an empty self-hosted group', async () => {
    request.mockReturnValue(of({ data: [{ id: 'grp-empty', name: 'Empty', peers: null, resources: null }] }));

    await expect(client.listGroups()).resolves.toEqual([expect.objectContaining({ id: 'grp-empty' })]);
  });

  it('accepts a router with null peer groups', async () => {
    request.mockReturnValue(of({ data: { id: 'router-1', network_id: 'net-1', peer_groups: null } }));

    await expect(client.createRouter('net-1', 'grp-1')).resolves.toEqual(expect.objectContaining({ id: 'router-1' }));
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
});
