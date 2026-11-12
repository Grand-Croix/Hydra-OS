import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { listAccounts } = vi.hoisted(() => ({
  listAccounts: vi.fn(),
}));

vi.mock('@repo/auth/client', () => ({ authClient: { listAccounts } }));

import { useRequiresTwoFactorSetup, type TwoFactorGateSession } from '../use-requires-two-factor-setup';

function session(twoFactorEnabled: boolean): TwoFactorGateSession {
  return { user: { id: 'user-1', twoFactorEnabled } };
}

function renderGate(initial: { session: TwoFactorGateSession | null; bypassed: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(({ session, bypassed }: typeof initial) => useRequiresTwoFactorSetup(session, bypassed), {
    wrapper,
    initialProps: initial,
  });
}

afterEach(() => {
  listAccounts.mockReset();
});

describe('useRequiresTwoFactorSetup', () => {
  it('never requires setup when 2FA is already enabled', () => {
    const { result } = renderGate({ session: session(true), bypassed: false });

    expect(result.current).toEqual({ requiresSetup: false, isPending: false });
    expect(listAccounts).not.toHaveBeenCalled();
  });

  it('never requires setup in dev/local-simulation builds, without even checking accounts', () => {
    const { result } = renderGate({ session: session(false), bypassed: true });

    expect(result.current).toEqual({ requiresSetup: false, isPending: false });
    expect(listAccounts).not.toHaveBeenCalled();
  });

  it('requires setup for a member with a password credential and no 2FA', async () => {
    listAccounts.mockResolvedValue({ data: [{ providerId: 'credential' }], error: null });
    const { result } = renderGate({ session: session(false), bypassed: false });

    expect(result.current.isPending).toBe(true);
    await waitFor(() => expect(result.current).toEqual({ requiresSetup: true, isPending: false }));
  });

  it('exempts an SSO JIT-provisioned member with no password credential', async () => {
    listAccounts.mockResolvedValue({ data: [{ providerId: 'okta-org-1' }], error: null });
    const { result } = renderGate({ session: session(false), bypassed: false });

    await waitFor(() => expect(result.current).toEqual({ requiresSetup: false, isPending: false }));
  });

  it('fails closed (still requires setup) when the account lookup errors', async () => {
    listAccounts.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const { result } = renderGate({ session: session(false), bypassed: false });

    await waitFor(() => expect(result.current).toEqual({ requiresSetup: true, isPending: false }));
  });

  it('does nothing without a session', () => {
    const { result } = renderGate({ session: null, bypassed: false });

    expect(result.current).toEqual({ requiresSetup: false, isPending: false });
    expect(listAccounts).not.toHaveBeenCalled();
  });
});
