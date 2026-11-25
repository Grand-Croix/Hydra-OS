import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signOut, navigate } = vi.hoisted(() => ({ signOut: vi.fn(), navigate: vi.fn() }));

vi.mock('@repo/auth/client', () => ({ signOut }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

import { markSsoSessionRequired, SSO_SESSION_REQUIRED_QUERY_KEY } from '~/lib/sso-session-required';
import { SsoSessionRequiredNotice } from '../sso-session-required-notice';

const refusal = { status: 403, body: { statusCode: 403, message: 'x', error: 'SSO_SESSION_REQUIRED' } };

function renderNotice() {
  const queryClient = new QueryClient();
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <SsoSessionRequiredNotice email="ada@acme.test" />
    </QueryClientProvider>
  );
  const { rerender } = render(tree());
  return { queryClient, renderShellAgain: () => rerender(tree()) };
}

describe('SsoSessionRequiredNotice', () => {
  beforeEach(() => {
    signOut.mockReset();
    navigate.mockReset();
    signOut.mockImplementation(({ fetchOptions }: { fetchOptions: { onSuccess: () => void } }) =>
      fetchOptions.onSuccess(),
    );
  });

  it('renders nothing while the flag is not set', () => {
    const { queryClient } = renderNotice();

    expect(queryClient.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Sign in with SSO' })).not.toBeInTheDocument();
  });

  it('shows the two texts and the button when the flag is set', async () => {
    const { queryClient } = renderNotice();

    act(() => markSsoSessionRequired(queryClient, refusal));

    expect(
      await screen.findByText('This organization requires sign-in through its SSO provider.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Sign in with SSO, or select another organization in the menu at the top right.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with SSO' })).toBeInTheDocument();
  });

  it('signs out and opens the login page with the email in the SSO form', async () => {
    const { queryClient } = renderNotice();
    act(() => markSsoSessionRequired(queryClient, refusal));

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with SSO' }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: '/auth/login', search: { ssoEmail: 'ada@acme.test' } });
    expect(queryClient.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).not.toBe(true);
  });

  it('renders nothing again after the query cache is cleared and the shell renders again', async () => {
    const { queryClient, renderShellAgain } = renderNotice();
    act(() => markSsoSessionRequired(queryClient, refusal));
    await screen.findByRole('button', { name: 'Sign in with SSO' });

    act(() => queryClient.clear());
    renderShellAgain();

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Sign in with SSO' })).not.toBeInTheDocument(),
    );
  });
});
