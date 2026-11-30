import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { ssoMock, emailMock, sendOtpMock, useSearchMock, navigateMock, checkSsoDomainMock } = vi.hoisted(() => ({
  ssoMock: vi.fn(),
  sendOtpMock: vi.fn(),
  emailMock: vi.fn(),
  useSearchMock: vi.fn(),
  navigateMock: vi.fn(),
  checkSsoDomainMock: vi.fn(),
}));

vi.mock('@repo/auth/client', () => ({
  signIn: { email: emailMock, sso: ssoMock },
  emailOtp: { sendVerificationOtp: sendOtpMock },
  useSession: () => ({ data: null }),
}));

vi.mock('~/lib/api', () => ({
  tsr: { checkSsoDomain: { query: checkSsoDomainMock } },
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
    Navigate: () => null,
    useNavigate: () => navigateMock,
    useSearch: useSearchMock,
  };
});

import { Route, SSO_NO_PROVIDER_MESSAGE } from './login';

async function renderLogin() {
  const LoginPage = Route.options.component;
  if (!LoginPage) throw new Error('login route has no component');
  const result = render(
    <QueryClientProvider client={new QueryClient()}>
      <Suspense fallback={null}>
        <LoginPage />
      </Suspense>
    </QueryClientProvider>,
  );
  await screen.findByLabelText('Email Address');
  return result;
}

async function enterSsoModeWithEmail(email: string) {
  fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with SSO' }));
  await screen.findByRole('button', { name: 'Continue with SSO' });
}

const originalLocation = window.location;

function stubAssignableLocation() {
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation } });
}

describe('LoginPage sso flow', () => {
  beforeAll(async () => {
    await Route.options.component?.preload?.();
  });

  beforeEach(() => {
    ssoMock.mockReset();
    emailMock.mockReset();
    sendOtpMock.mockReset();
    window.sessionStorage.clear();
    useSearchMock.mockReset();
    navigateMock.mockReset();
    checkSsoDomainMock.mockReset();
    useSearchMock.mockReturnValue({});
    ssoMock.mockResolvedValue({ data: null, error: null });
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: false } });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  it('carries the typed email into sso mode', async () => {
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    expect(screen.getByLabelText('Email Address')).toHaveValue('user@example.com');
  });

  it('calls signIn.sso with the sanitized relative redirect', async () => {
    useSearchMock.mockReturnValue({ redirect: '/servers' });
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    await waitFor(() =>
      expect(ssoMock).toHaveBeenCalledWith({
        email: 'user@example.com',
        callbackURL: '/servers',
        errorCallbackURL: '/auth/login?redirect=%2Fservers',
      }),
    );
  });

  it('falls back to the root callback for unsafe redirects', async () => {
    useSearchMock.mockReturnValue({ redirect: 'https://evil.example.com/phish' });
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    await waitFor(() =>
      expect(ssoMock).toHaveBeenCalledWith({
        email: 'user@example.com',
        callbackURL: '/',
        errorCallbackURL: '/auth/login',
      }),
    );
  });

  it('follows the idp redirect url via the manual data.url fallback', async () => {
    stubAssignableLocation();
    ssoMock.mockResolvedValue({
      data: { url: 'https://idp.example.com/authorize?client_id=hydraos-sso' },
      error: null,
    });
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    await waitFor(() => expect(window.location.href).toBe('https://idp.example.com/authorize?client_id=hydraos-sso'));
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the continue button pending after the idp redirect is issued', async () => {
    stubAssignableLocation();
    ssoMock.mockResolvedValue({ data: { url: 'https://idp.example.com/authorize' }, error: null });
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    await waitFor(() => expect(window.location.href).toBe('https://idp.example.com/authorize'));
    expect(screen.getByRole('button', { name: 'Continue with SSO' })).toBeDisabled();
  });

  it('stays on the page when signIn.sso resolves without a redirect url', async () => {
    stubAssignableLocation();
    const initialHref = window.location.href;
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    await waitFor(() => expect(ssoMock).toHaveBeenCalled());
    expect(window.location.href).toBe(initialHref);
  });

  it('shows the no-provider message when sso sign-in returns 404', async () => {
    ssoMock.mockResolvedValue({ data: null, error: { status: 404, message: 'No provider found' } });
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(SSO_NO_PROVIDER_MESSAGE);
  });

  it('shows the generic error instead of the raw server message for a non-404 sso sign-in error', async () => {
    ssoMock.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        message: 'The tokenEndpoint URL (http://127.0.0.1:5556/dex/token) is not publicly routable.',
      },
    });
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('SSO sign-in failed. Try again or sign in with your password.');
    expect(alert).not.toHaveTextContent('127.0.0.1');
    expect(alert).not.toHaveTextContent('dex/token');
  });

  it('renders the callback error banner from the search params', async () => {
    useSearchMock.mockReturnValue({ error: 'account not linked' });
    await renderLogin();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "We couldn't link your SSO sign-in to your existing account. If your email address isn't verified yet, verify it and try again.",
    );
  });

  it('offers to send a verification code to the remembered sso email after a link failure', async () => {
    window.sessionStorage.setItem('sso-email', 'user@acme.test');
    sendOtpMock.mockResolvedValue({ error: null });
    useSearchMock.mockReturnValue({ error: 'account not linked', redirect: '/servers' });
    await renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Send a verification code to user@acme.test' }));
    await waitFor(() =>
      expect(sendOtpMock).toHaveBeenCalledWith({ email: 'user@acme.test', type: 'email-verification' }),
    );
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({
        to: '/auth/verify-email',
        search: { sso: true, redirect: '/servers' },
        state: expect.any(Function),
      }),
    );
  });

  it('shows a send failure instead of navigating when the code cannot be sent', async () => {
    window.sessionStorage.setItem('sso-email', 'user@acme.test');
    sendOtpMock.mockResolvedValue({ error: { message: 'Too many requests' } });
    useSearchMock.mockReturnValue({ error: 'account not linked' });
    await renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Send a verification code to user@acme.test' }));
    expect(await screen.findByText('Too many requests')).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('links to the verify-email page when no sso email is remembered', async () => {
    useSearchMock.mockReturnValue({ error: 'account not linked' });
    await renderLogin();
    expect(screen.getByText('Verify your email')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send a verification code/ })).not.toBeInTheDocument();
  });

  it('does not offer verification for other callback failures', async () => {
    window.sessionStorage.setItem('sso-email', 'user@acme.test');
    useSearchMock.mockReturnValue({ error: 'unable to link account' });
    await renderLogin();
    expect(screen.queryByRole('button', { name: /Send a verification code/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Verify your email')).not.toBeInTheDocument();
  });

  it('keeps a standing link for resuming email verification on the password form', async () => {
    await renderLogin();
    expect(screen.getByText('Need to verify your email?')).toBeInTheDocument();
  });

  it('remembers the email typed for sso so a link failure can offer verification', async () => {
    ssoMock.mockResolvedValue({ data: { url: 'https://idp.example.com/authorize' }, error: null });
    stubAssignableLocation();
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SSO' }));
    await waitFor(() => expect(window.sessionStorage.getItem('sso-email')).toBe('user@example.com'));
  });

  it('starts in sso mode with the verified email after returning from verification', async () => {
    useSearchMock.mockReturnValue({ ssoEmail: 'user@acme.test', verified: true });
    await renderLogin();
    expect(screen.getByRole('status')).toHaveTextContent('Your email is verified. Continue with SSO');
    expect(screen.getByLabelText('Email Address')).toHaveValue('user@acme.test');
    expect(screen.getByRole('button', { name: 'Continue with SSO' })).toBeInTheDocument();
  });

  it('shows the generic verified banner without an sso email', async () => {
    useSearchMock.mockReturnValue({ verified: true });
    await renderLogin();
    expect(screen.getByRole('status')).toHaveTextContent('Your email is verified. Sign in to continue.');
  });

  it('renders a retry-sso banner (not the password guidance) for the unable-to-link-account callback', async () => {
    useSearchMock.mockReturnValue({ error: 'unable to link account' });
    await renderLogin();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'SSO sign-in could not finish linking your account. Try signing in with SSO again, or contact your administrator if this keeps happening.',
    );
    expect(alert).not.toHaveTextContent('Sign in with your password');
  });

  it('still shows the required-sso-org message verbatim from a blocked password sign-in', async () => {
    emailMock.mockResolvedValue({
      data: null,
      error: { message: 'Your organization requires SSO sign-in. Use Sign in with SSO.' },
    });
    await renderLogin();
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'member@acme.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'hunter2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your organization requires SSO sign-in. Use Sign in with SSO.',
    );
  });

  it('returns to the password form from sso mode', async () => {
    await renderLogin();
    await enterSsoModeWithEmail('user@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with password instead' }));
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
  });
});

describe('LoginPage sso domain auto-detect', () => {
  beforeAll(async () => {
    await Route.options.component?.preload?.();
  });

  beforeEach(() => {
    ssoMock.mockReset();
    useSearchMock.mockReset();
    checkSsoDomainMock.mockReset();
    useSearchMock.mockReturnValue({});
    ssoMock.mockResolvedValue({ data: null, error: null });
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: false } });
  });

  function blurEmail(value: string) {
    const input = screen.getByLabelText('Email Address');
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  }

  it('auto-switches to sso mode with the email prefilled when the check reports availability', async () => {
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: true } });
    await renderLogin();
    blurEmail('User@Example.COM');
    await screen.findByRole('button', { name: 'Continue with SSO' });
    expect(checkSsoDomainMock).toHaveBeenCalledWith({ query: { email: 'user@example.com' } });
    expect(screen.getByLabelText('Email Address')).toHaveValue('User@Example.COM');
  });

  it('stays in password mode when the check reports no availability', async () => {
    await renderLogin();
    blurEmail('user@example.com');
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue with SSO' })).not.toBeInTheDocument();
  });

  it('does not check an invalid email', async () => {
    await renderLogin();
    blurEmail('not-an-email');
    expect(checkSsoDomainMock).not.toHaveBeenCalled();
  });

  it('checks a distinct email at most once', async () => {
    await renderLogin();
    blurEmail('user@example.com');
    blurEmail('user@example.com');
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(1));
    blurEmail('other@example.com');
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(2));
  });

  it('does not auto-switch again after switching back to password sign-in', async () => {
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: true } });
    await renderLogin();
    blurEmail('user@example.com');
    await screen.findByRole('button', { name: 'Continue with SSO' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with password instead' }));
    await screen.findByLabelText('Password');
    fireEvent.blur(screen.getByLabelText('Email Address'));
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('never checks an email dismissed from manually entered sso mode', async () => {
    await renderLogin();
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with SSO' }));
    await screen.findByRole('button', { name: 'Continue with SSO' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with password instead' }));
    await screen.findByLabelText('Password');
    fireEvent.blur(screen.getByLabelText('Email Address'));
    expect(checkSsoDomainMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('does not move focus into the sso email field on the auto-switch', async () => {
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: true } });
    await renderLogin();
    blurEmail('user@example.com');
    await screen.findByRole('button', { name: 'Continue with SSO' });
    expect(screen.getByLabelText('Email Address')).not.toHaveFocus();
  });

  it('focuses the sso email field when sso mode is entered manually', async () => {
    await renderLogin();
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with SSO' }));
    await screen.findByRole('button', { name: 'Continue with SSO' });
    expect(screen.getByLabelText('Email Address')).toHaveFocus();
  });

  it('skips the auto-switch while the password field is focused', async () => {
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: true } });
    await renderLogin();
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'user@example.com' } });
    screen.getByLabelText('Password').focus();
    fireEvent.blur(screen.getByLabelText('Email Address'));
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue with SSO' })).not.toBeInTheDocument();
  });

  it('skips the auto-switch when the password field already has a value', async () => {
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: true } });
    await renderLogin();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'hunter2' } });
    blurEmail('user@example.com');
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue with SSO' })).not.toBeInTheDocument();
  });

  it('announces the sso mode description in a polite live region', async () => {
    checkSsoDomainMock.mockResolvedValue({ status: 200, body: { ssoAvailable: true } });
    await renderLogin();
    blurEmail('user@example.com');
    await screen.findByRole('button', { name: 'Continue with SSO' });
    expect(
      screen.getByText("Enter your work email to continue with your organization's identity provider."),
    ).toHaveAttribute('aria-live', 'polite');
  });

  it('keeps password sign-in usable when the check fails', async () => {
    checkSsoDomainMock.mockRejectedValue(new Error('network down'));
    await renderLogin();
    blurEmail('user@example.com');
    await waitFor(() => expect(checkSsoDomainMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled();
  });
});
