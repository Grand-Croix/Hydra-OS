import { getPluginConfigToken } from '@hydrahost/plugin-sdk';
import { BadGatewayException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RedisCloudApiClient } from '../rediscloud-api-client';

const config = {
  apiBaseUrl: 'https://api.redislabs.com/v1',
  apiKey: 'key-abc',
  apiSecret: 'secret-xyz',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function taskResponse(status: string, extra: Record<string, unknown> = {}) {
  return jsonResponse({ taskId: 'task-1', status, ...extra });
}

function completedTask(resourceId: number) {
  return jsonResponse({ taskId: 'task-1', status: 'processing-completed', response: { resourceId } });
}

async function makeClient() {
  const moduleRef = await Test.createTestingModule({
    providers: [RedisCloudApiClient, { provide: getPluginConfigToken('rediscloud-zone-acl'), useValue: config }],
  }).compile();
  return moduleRef.get(RedisCloudApiClient);
}

function settle<T>(pending: Promise<T>): Promise<T> {
  const tracked = pending.then(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
  return vi.runAllTimersAsync().then(() =>
    tracked.then((outcome) => {
      if (outcome.ok) return outcome.value;
      throw outcome.error;
    }),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('RedisCloudApiClient.createAclUser', () => {
  it('posts to /acl/users, polls the task to completion, and returns the created resource id', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(taskResponse('received'))
      .mockResolvedValueOnce(taskResponse('processing-in-progress'))
      .mockResolvedValueOnce(completedTask(77));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    const userId = await settle(client.createAclUser('zone-a', 'zone-a', 'pw'));

    expect(userId).toBe(77);
    const [postUrl, postInit] = fetchMock.mock.calls[0] ?? [];
    expect(postUrl).toBe('https://api.redislabs.com/v1/acl/users');
    expect(postInit.method).toBe('POST');
    expect(postInit.headers['x-api-key']).toBe('key-abc');
    expect(postInit.headers['x-api-secret-key']).toBe('secret-xyz');
    expect(JSON.parse(postInit.body)).toEqual({ name: 'zone-a', role: 'zone-a', password: 'pw' });
    const [pollUrl, pollInit] = fetchMock.mock.calls[1] ?? [];
    expect(pollUrl).toBe('https://api.redislabs.com/v1/tasks/task-1');
    expect(pollInit.method).toBe('GET');
  });

  it('resolves the resource id from the nested resource envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ taskId: 'task-1', status: 'processing-completed', response: { resource: { id: 88 } } }),
      ),
    );

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).resolves.toBe(88);
  });

  it('throws BadGatewayException when the task ends in processing-error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(taskResponse('processing-error', { response: { error: { description: 'boom' } } })),
    );

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('throws BadGatewayException when a completed task carries no resource id', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(taskResponse('processing-completed')));

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('throws BadGatewayException when the task never completes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(taskResponse('processing-in-progress'))),
    );

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('returns the resource id when the task completes on the final allowed poll', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        calls += 1;
        return Promise.resolve(calls >= 61 ? completedTask(99) : taskResponse('processing-in-progress'));
      }),
    );

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).resolves.toBe(99);
  });

  it('throws BadGatewayException on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ message: 'denied' }, 403)));

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('throws when the submit response is not a task envelope', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ name: 'zone-a' })));

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).rejects.toThrow();
  });

  it('throws BadGatewayException when RedisCloud is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));

    const client = await makeClient();
    await expect(settle(client.createAclUser('zone-a', 'zone-a', 'pw'))).rejects.toBeInstanceOf(BadGatewayException);
  });
});

describe('RedisCloudApiClient.deleteAclUser', () => {
  it('resolves normally when the resource is already gone (404)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).resolves.toBeUndefined();
  });

  it('resolves without polling when the delete returns an empty body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.redislabs.com/v1/acl/users/9');
    expect(init.method).toBe('DELETE');
  });

  it('polls the async delete task to completion when the delete returns a task envelope', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(taskResponse('received'))
      .mockResolvedValueOnce(completedTask(9));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).resolves.toBeUndefined();
    const [pollUrl, pollInit] = fetchMock.mock.calls[1] ?? [];
    expect(pollUrl).toBe('https://api.redislabs.com/v1/tasks/task-1');
    expect(pollInit.method).toBe('GET');
  });

  it('throws BadGatewayException when the async delete task fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(taskResponse('processing-error')));

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('treats a not-found processing-error task as a successful deletion (by error.type)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        taskResponse('processing-error', {
          response: {
            error: { status: '404 NOT_FOUND', type: 'ACL_USER_NOT_FOUND', description: 'ACL user not found' },
          },
        }),
      ),
    );

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).resolves.toBeUndefined();
  });

  it('treats a not-found processing-error task as a successful deletion (by description)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        taskResponse('processing-error', {
          response: { error: { description: 'The requested ACL user does not exist' } },
        }),
      ),
    );

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).resolves.toBeUndefined();
  });

  it('throws BadGatewayException on a non-404 delete failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 500 })));

    const client = await makeClient();
    await expect(settle(client.deleteAclUser(9))).rejects.toBeInstanceOf(BadGatewayException);
  });
});

describe('RedisCloudApiClient.createAclRule', () => {
  it('posts to /acl/redisRules, polls the task, and returns the created rule id', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(taskResponse('received')).mockResolvedValueOnce(completedTask(11));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    expect(await settle(client.createAclRule('zone-a-rule', '+@read ~zone-a:*'))).toBe(11);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.redislabs.com/v1/acl/redisRules');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ name: 'zone-a-rule', redisRule: '+@read ~zone-a:*' });
  });

  it('throws when the submit response is not a task envelope', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ name: 'zone-a-rule' })));

    const client = await makeClient();
    await expect(settle(client.createAclRule('zone-a-rule', '+@read'))).rejects.toThrow();
  });
});

describe('RedisCloudApiClient.createAclRole', () => {
  it('posts to /acl/roles binding the rule to the target database and returns the created role id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(completedTask(22));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    expect(await settle(client.createAclRole('zone-a-role', 'zone-a-rule', 7, 20))).toBe(22);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.redislabs.com/v1/acl/roles');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      name: 'zone-a-role',
      redisRules: [{ ruleName: 'zone-a-rule', databases: [{ subscriptionId: 7, databaseId: 20 }] }],
    });
  });
});

describe('RedisCloudApiClient.deleteAclRole', () => {
  it('deletes via DELETE /acl/roles/:id and tolerates a 404', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    await expect(settle(client.deleteAclRole(22))).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.redislabs.com/v1/acl/roles/22');
    expect(init.method).toBe('DELETE');
  });
});

describe('RedisCloudApiClient.deleteAclRule', () => {
  it('deletes via DELETE /acl/redisRules/:id and tolerates a 404', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    await expect(settle(client.deleteAclRule(11))).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.redislabs.com/v1/acl/redisRules/11');
    expect(init.method).toBe('DELETE');
  });
});

describe('RedisCloudApiClient.resolveSubscriptionId', () => {
  it('returns the id of the subscription matching by name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          subscriptions: [
            { id: 1, name: 'other' },
            { id: 2, name: 'target' },
          ],
        }),
      ),
    );

    const client = await makeClient();
    expect(await client.resolveSubscriptionId('target')).toBe(2);
  });

  it('throws BadGatewayException when no subscription matches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ subscriptions: [] })));

    const client = await makeClient();
    await expect(client.resolveSubscriptionId('missing')).rejects.toBeInstanceOf(BadGatewayException);
  });
});

describe('RedisCloudApiClient.resolveDatabaseId', () => {
  it('flatMaps across subscription groups and returns the id of the matching database', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        subscription: [
          { databases: [{ id: 10, name: 'other' }] },
          { databases: [{ id: 20, name: 'target' }, { id: 30, name: 'also-other' }] },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = await makeClient();
    expect(await client.resolveDatabaseId(7, 'target')).toBe(20);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.redislabs.com/v1/subscriptions/7/databases');
    expect(init.method).toBe('GET');
  });

  it('throws BadGatewayException when no database matches across any group', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          subscription: [{ databases: [{ id: 10, name: 'other' }] }, { databases: [] }],
        }),
      ),
    );

    const client = await makeClient();
    await expect(client.resolveDatabaseId(7, 'missing')).rejects.toBeInstanceOf(BadGatewayException);
  });
});

