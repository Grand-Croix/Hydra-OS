import { afterEach, describe, expect, it, vi } from 'vitest';

import { HubAdminClient } from './hub-client';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch() {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('HubAdminClient.send', () => {
  it('sends a non-object body to the hub instead of dropping it', async () => {
    const fetch = stubFetch();
    await new HubAdminClient('http://hub.test').send('POST', '/api/v1/x', 'raw');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe('"raw"');
  });

  it('sends no body when the step gives none', async () => {
    const fetch = stubFetch();
    await new HubAdminClient('http://hub.test').send('GET', '/api/v1/x');
    expect(fetch.mock.calls[0]?.[1]?.body).toBeUndefined();
  });
});
