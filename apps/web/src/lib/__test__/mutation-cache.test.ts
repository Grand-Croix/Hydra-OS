import { SSO_SESSION_REQUIRED_ERROR } from '@repo/api-client';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { toastError, toastSuccess } = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: toastSuccess } }));

import { createMutationCache } from '../mutation-cache';
import { SSO_SESSION_REQUIRED_QUERY_KEY } from '../sso-session-required';

function newClient() {
  const client: QueryClient = new QueryClient({ mutationCache: createMutationCache(() => client) });
  return client;
}

type Meta = { errorMessage?: string; successMessage?: string; silent?: boolean };

async function runFailing(client: QueryClient, meta?: Meta, error: unknown = new Error('server said no')) {
  const mutation = client.getMutationCache().build(client, {
    mutationFn: () => Promise.reject(error),
    meta,
  });
  await mutation.execute(undefined).catch(() => undefined);
}

async function runSucceeding(client: QueryClient, meta?: Meta) {
  const mutation = client.getMutationCache().build(client, {
    mutationFn: () => Promise.resolve({ status: 200 }),
    meta,
  });
  await mutation.execute(undefined);
}

const ssoSessionRequired = { status: 403, body: { error: SSO_SESSION_REQUIRED_ERROR } };

describe('createMutationCache', () => {
  beforeEach(() => {
    toastError.mockClear();
    toastSuccess.mockClear();
  });

  it("toasts a failed mutation's meta.errorMessage", async () => {
    await runFailing(newClient(), { errorMessage: 'Failed to mark notifications as read. Please try again.' });

    expect(toastError).toHaveBeenCalledWith('Failed to mark notifications as read. Please try again.');
  });

  it('falls back to the error message when meta has none', async () => {
    await runFailing(newClient());

    expect(toastError).toHaveBeenCalledWith('server said no');
  });

  it('stays quiet for a silent mutation', async () => {
    await runFailing(newClient(), { silent: true, errorMessage: 'ignored' });

    expect(toastError).not.toHaveBeenCalled();
  });

  it("toasts a successful mutation's meta.successMessage", async () => {
    await runSucceeding(newClient(), { successMessage: 'Notification settings saved' });

    expect(toastSuccess).toHaveBeenCalledWith('Notification settings saved');
  });

  it('shows no success toast without a successMessage or when silent', async () => {
    const client = newClient();
    await runSucceeding(client);
    await runSucceeding(client, { silent: true, successMessage: 'ignored' });

    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('flags an SSO session as required when a mutation fails with that 403', async () => {
    const client = newClient();
    await runFailing(client, undefined, ssoSessionRequired);

    expect(client.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBe(true);
  });

  it('still flags the SSO session for a silent mutation, without a toast', async () => {
    const client = newClient();
    await runFailing(client, { silent: true }, ssoSessionRequired);

    expect(client.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('leaves the SSO flag unset for other failures', async () => {
    const client = newClient();
    await runFailing(client, undefined, { status: 403, body: { error: 'FORBIDDEN' } });

    expect(client.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBeUndefined();
  });
});
