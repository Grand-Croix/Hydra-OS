import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigate = vi.fn();
const signUpEmail = vi.fn();
const refetchSession = vi.fn();

let search: { redirect?: string } = {};

vi.mock('@repo/auth/client', () => ({
  signUp: { email: (...args: unknown[]) => signUpEmail(...args) },
  useSession: () => ({ refetch: refetchSession }),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
  useSearch: () => search,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SignupPage } from '../signup';

function renderSignup() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SignupPage />
    </QueryClientProvider>,
  );
}

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Ada' } });
  fireEvent.change(screen.getByLabelText('Last Name'), { target: { value: 'Lovelace' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-enough-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
}

beforeEach(() => {
  navigate.mockReset();
  signUpEmail.mockReset();
  refetchSession.mockReset();
  search = {};
});

describe('SignupPage routing', () => {
  it('goes to two-factor setup and refetches the session when a token comes back', async () => {
    search = { redirect: '/servers' };
    signUpEmail.mockResolvedValue({ data: { token: 'session-token' }, error: null });
    renderSignup();
    fillAndSubmit();

    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(refetchSession).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({
      to: '/auth/setup-two-factor',
      search: { redirect: '/servers' },
    });
  });

  it('goes to email verification with the address in router state when no token comes back', async () => {
    signUpEmail.mockResolvedValue({ data: { token: null }, error: null });
    renderSignup();
    fillAndSubmit();

    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(refetchSession).not.toHaveBeenCalled();

    const call = navigate.mock.calls[0][0];
    expect(call.to).toBe('/auth/verify-email');
    expect(call.search).toEqual({});
    expect(call.state({})).toEqual({ email: 'ada@example.com' });
  });

  it('surfaces the error and stays put when sign-up fails', async () => {
    signUpEmail.mockResolvedValue({ data: null, error: { message: 'Email already in use' } });
    renderSignup();
    fillAndSubmit();

    expect(await screen.findByText('Email already in use')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    expect(refetchSession).not.toHaveBeenCalled();
  });
});
