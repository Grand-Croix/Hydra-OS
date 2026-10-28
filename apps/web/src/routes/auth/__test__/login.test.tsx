import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigate = vi.fn();
const signInEmail = vi.fn();
const sendVerificationOtp = vi.fn();

let search: { redirect?: string } = {};

vi.mock('@repo/auth/client', () => ({
  signIn: { email: (...args: unknown[]) => signInEmail(...args) },
  emailOtp: { sendVerificationOtp: (...args: unknown[]) => sendVerificationOtp(...args) },
  useSession: () => ({ data: null }),
}));

vi.mock('~/lib/env', () => ({ isLocalSimulationEnabled: () => false }));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
  useSearch: () => search,
  Navigate: () => null,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

import { LoginPage } from '../login';

function renderLogin() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <LoginPage />
    </QueryClientProvider>,
  );
}

function submitCredentials() {
  fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'user@example.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-good-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Login' }));
}

beforeEach(() => {
  navigate.mockReset();
  signInEmail.mockReset();
  sendVerificationOtp.mockReset();
  sendVerificationOtp.mockResolvedValue({ error: null });
  search = {};
});

describe('LoginPage email-not-verified recovery', () => {
  it('resends the code and routes to verification, preserving the redirect', async () => {
    search = { redirect: '/deployments' };
    signInEmail.mockResolvedValue({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' } });
    renderLogin();
    submitCredentials();

    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(sendVerificationOtp).toHaveBeenCalledWith({ email: 'user@example.com', type: 'email-verification' });

    const call = navigate.mock.calls[0][0];
    expect(call.to).toBe('/auth/verify-email');
    expect(call.search).toEqual({ redirect: '/deployments' });
    expect(call.state({})).toEqual({ email: 'user@example.com' });
  });
});

describe('LoginPage other errors', () => {
  it('keeps a generic error and does not navigate', async () => {
    signInEmail.mockResolvedValue({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    renderLogin();
    submitCredentials();

    await waitFor(() => expect(screen.getByText('Invalid email or password')).toBeInTheDocument());
    expect(navigate).not.toHaveBeenCalled();
    expect(sendVerificationOtp).not.toHaveBeenCalled();
  });
});
