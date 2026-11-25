import { MutationObserver, QueryClient, type MutationOptions } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMutationCache } from '../mutation-cache';
import { SSO_SESSION_REQUIRED_QUERY_KEY } from '../sso-session-required';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

// main.tsx builds its cache with createMutationCache, so these pin what pages such as zone telemetry show.
function run(options: MutationOptions) {
  const client: QueryClient = new QueryClient({ mutationCache: createMutationCache(() => client) });
  const done = new MutationObserver(client, options).mutate().catch(() => undefined);
  return { client, done };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('createMutationCache', () => {
  it('toasts the server reason exactly once when a telemetry save answers 400', async () => {
    const reason = 'scrapeTimeoutSeconds (200) must be below chassisStatusIntervalSeconds (120)';
    await run({
      mutationFn: () =>
        Promise.reject({ status: 400, body: { statusCode: 400, message: reason }, headers: new Headers() }),
    }).done;

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(reason);
  });

  it('falls back to the generic copy for an error with no message', async () => {
    await run({ mutationFn: () => Promise.reject({ status: 500, body: null }) }).done;

    expect(toast.error).toHaveBeenCalledWith('Something went wrong');
  });

  it('flags the SSO session on a 403 SSO_SESSION_REQUIRED, even for a silent mutation', async () => {
    const { client, done } = run({
      mutationFn: () =>
        Promise.reject({ status: 403, body: { statusCode: 403, message: 'x', error: 'SSO_SESSION_REQUIRED' } }),
      meta: { silent: true },
    });
    await done;

    expect(client.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });
});
