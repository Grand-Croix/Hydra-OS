import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const navigate = vi.fn();
const verifyEmail = vi.fn();
const sendVerificationOtp = vi.fn();

let search: { redirect?: string } = {};
let locationState: { email?: string } = {};

vi.mock('@repo/auth/client', () => ({
  emailOtp: {
    verifyEmail: (...args: unknown[]) => verifyEmail(...args),
    sendVerificationOtp: (...args: unknown[]) => sendVerificationOtp(...args),
  },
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
  search = {};
  locationState = { email: 'user@example.com' };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('VerifyEmailPage without router state', () => {
  it('routes back to login instead of crashing', () => {
    locationState = {};
    render(<VerifyEmailPage />);
    expect(screen.getByRole('link', { name: /back to login/i })).toBeInTheDocument();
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
