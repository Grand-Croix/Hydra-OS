import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const navigate = vi.fn();
const verifyEmail = vi.fn();
const sendVerificationOtp = vi.fn();
const getSignUpModeMock = vi.fn();
const getSession = vi.fn();

let search: { redirect?: string; email?: string; sso?: boolean } = {};
let locationState: { email?: string } = {};

vi.mock('@repo/auth/client', () => ({
  emailOtp: {
    verifyEmail: (...args: unknown[]) => verifyEmail(...args),
    sendVerificationOtp: (...args: unknown[]) => sendVerificationOtp(...args),
  },
  getSignUpMode: (...args: unknown[]) => getSignUpModeMock(...args),
  getSession: (...args: unknown[]) => getSession(...args),
  SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS: 60,
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
  useSearch: () => search,
  useLocation: ({ select }: { select: (location: { state: { email?: string } }) => unknown }) =>
    select({ state: locationState }),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('@repo/ui/components/input-otp', () => ({
  InputOTP: ({
    value,
    onChange,
    onComplete,
    disabled,
    maxLength,
  }: {
    value?: string;
    onChange?: (value: string) => void;
    onComplete: (otp: string) => void;
    disabled?: boolean;
    maxLength: number;
  }) => (
    <input
      aria-label="otp"
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) => {
        onChange?.(event.target.value);
        if (event.target.value.length === maxLength) onComplete(event.target.value);
      }}
    />
  ),
  InputOTPGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  InputOTPSlot: () => <span />,
}));

import { VerifyEmailPage } from '../verify-email';

function typeCode(code: string) {
  fireEvent.change(screen.getByLabelText('otp'), { target: { value: code } });
}

function otpInput() {
  return screen.getByLabelText('otp') as HTMLInputElement;
}

beforeEach(() => {
  vi.useFakeTimers();
  navigate.mockReset();
  verifyEmail.mockReset();
  sendVerificationOtp.mockReset();
  getSignUpModeMock.mockReset();
  getSession.mockReset();
  getSession.mockResolvedValue({ data: { user: { id: 'user-1' } } });
  getSignUpModeMock.mockResolvedValue({ data: { mode: 'verify-first' } });
  search = {};
  locationState = { email: 'user@example.com' };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('VerifyEmailPage without a pending code', () => {
  beforeEach(() => {
    locationState = {};
  });

  it('asks for the email instead of dead-ending, so a verification can be resumed later', () => {
    render(<VerifyEmailPage />);
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to login/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('otp')).not.toBeInTheDocument();
  });

  it('prefills the email from the link', () => {
    search = { email: 'back@example.com' };
    render(<VerifyEmailPage />);
    expect(screen.getByLabelText('Email address')).toHaveValue('back@example.com');
    expect(sendVerificationOtp).not.toHaveBeenCalled();
  });

  it('sends a fresh code and moves to code entry', async () => {
    sendVerificationOtp.mockResolvedValue({ error: null });
    render(<VerifyEmailPage />);
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: ' Back@Example.com ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    });
    expect(sendVerificationOtp).toHaveBeenCalledWith({ email: 'back@example.com', type: 'email-verification' });
    expect(screen.getByLabelText('otp')).toBeInTheDocument();
    expect(screen.getByText(/back@example\.com/)).toBeInTheDocument();
  });

  it('rejects an invalid address without calling the API', async () => {
    render(<VerifyEmailPage />);
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'not-an-email' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    });
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(sendVerificationOtp).not.toHaveBeenCalled();
  });

  it('surfaces a send failure and stays on the form', async () => {
    sendVerificationOtp.mockResolvedValue({ error: { message: 'Too many requests' } });
    render(<VerifyEmailPage />);
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'back@example.com' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    });
    expect(screen.getByText('Too many requests')).toBeInTheDocument();
    expect(screen.queryByLabelText('otp')).not.toBeInTheDocument();
  });
});

describe('VerifyEmailPage resumed from SSO without a pending code', () => {
  beforeEach(() => {
    locationState = {};
  });

  it('requests a code, verifies it and returns to login with the normalized email', async () => {
    search = { sso: true, redirect: '/deployments' };
    sendVerificationOtp.mockResolvedValue({ error: null });
    verifyEmail.mockResolvedValue({ error: null });
    render(<VerifyEmailPage />);

    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: ' Back@Example.com ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    });
    await act(async () => {
      typeCode('123456');
    });

    expect(verifyEmail).toHaveBeenCalledWith({ email: 'back@example.com', otp: '123456' });
    expect(navigate).toHaveBeenCalledWith({
      to: '/auth/login',
      search: { ssoEmail: 'back@example.com', verified: true, redirect: '/deployments' },
    });
  });
});

describe('VerifyEmailPage when no email delivery is configured', () => {
  it('explains that no code can be sent instead of pretending one was', async () => {
    getSignUpModeMock.mockResolvedValue({ data: { mode: 'unavailable' } });
    render(<VerifyEmailPage />);
    await act(async () => undefined);
    expect(screen.getByText(/no email delivery configured/i)).toBeInTheDocument();
    expect(screen.queryByLabelText('otp')).not.toBeInTheDocument();
  });
});

describe('VerifyEmailPage verification', () => {
  it('continues to two-factor setup and preserves the redirect on success', async () => {
    search = { redirect: '/deployments' };
    verifyEmail.mockResolvedValue({ error: null });
    render(<VerifyEmailPage />);

    await act(async () => {
      typeCode('123456');
    });

    expect(verifyEmail).toHaveBeenCalledWith({ email: 'user@example.com', otp: '123456' });
    expect(navigate).toHaveBeenCalledWith({
      to: '/auth/setup-two-factor',
      search: { redirect: '/deployments' },
    });
  });

  it('returns to the SSO login with the verified email when the flow came from SSO', async () => {
    search = { sso: true, redirect: '/deployments' };
    verifyEmail.mockResolvedValue({ error: null });
    render(<VerifyEmailPage />);

    await act(async () => {
      typeCode('123456');
    });

    expect(navigate).toHaveBeenCalledWith({
      to: '/auth/login',
      search: { ssoEmail: 'user@example.com', verified: true, redirect: '/deployments' },
    });
  });

  it('sends a session-less user to login as verified instead of two-factor setup', async () => {
    search = { redirect: '/deployments' };
    getSession.mockResolvedValue({ data: null });
    verifyEmail.mockResolvedValue({ error: null });
    render(<VerifyEmailPage />);

    await act(async () => {
      typeCode('123456');
    });

    expect(navigate).toHaveBeenCalledWith({
      to: '/auth/login',
      search: { verified: true, redirect: '/deployments' },
    });
  });

  it('shows an error, clears the input, and stays put on failure', async () => {
    verifyEmail.mockResolvedValue({ error: { message: 'Invalid verification code' } });
    render(<VerifyEmailPage />);

    await act(async () => {
      typeCode('000000');
    });

    expect(screen.getByText('Invalid verification code')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    expect(otpInput().value).toBe('');
  });

  it('shows a generic error and re-enables the input when verification throws', async () => {
    verifyEmail.mockRejectedValue(new Error('network down'));
    render(<VerifyEmailPage />);

    await act(async () => {
      typeCode('123456');
    });

    expect(screen.getByText('Verification failed')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    expect(otpInput().value).toBe('');
    expect(otpInput()).toBeEnabled();
  });
});

describe('VerifyEmailPage resend cooldown', () => {
  it('blocks an immediate resend while the cooldown is active', () => {
    render(<VerifyEmailPage />);
    const button = screen.getByRole('button', { name: /resend in/i });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(sendVerificationOtp).not.toHaveBeenCalled();
  });

  it('resends once the cooldown elapses and restarts it', async () => {
    sendVerificationOtp.mockResolvedValue({ error: null });
    render(<VerifyEmailPage />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const button = screen.getByRole('button', { name: /resend code/i });
    expect(button).toBeEnabled();

    await act(async () => {
      fireEvent.click(button);
    });

    expect(sendVerificationOtp).toHaveBeenCalledWith({ email: 'user@example.com', type: 'email-verification' });
    expect(screen.getByText(/new code is on its way/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resend in/i })).toBeDisabled();
  });

  it('surfaces a resend failure', async () => {
    sendVerificationOtp.mockResolvedValue({ error: { message: 'Failed to resend the code' } });
    render(<VerifyEmailPage />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /resend code/i }));
    });

    expect(screen.getByText('Failed to resend the code')).toBeInTheDocument();
  });
});
