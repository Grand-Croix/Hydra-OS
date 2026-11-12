// Proves: OtpCodeStep completes on six digits, gates resend on the cooldown and clears the code on error.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@repo/auth/client', () => ({ SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS: 60 }));

vi.mock('@repo/ui/components/input-otp', () => ({
  InputOTP: ({
    value,
    onChange,
    onComplete,
    maxLength,
  }: {
    value?: string;
    onChange?: (value: string) => void;
    onComplete: (otp: string) => void;
    maxLength: number;
  }) => (
    <input
      aria-label="otp"
      value={value ?? ''}
      onChange={(event) => {
        onChange?.(event.target.value);
        if (event.target.value.length === maxLength) onComplete(event.target.value);
      }}
    />
  ),
  InputOTPGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  InputOTPSlot: () => <span />,
}));

import { OtpCodeStep } from './otp-code-step';

const onComplete = vi.fn();
const onResend = vi.fn();

const renderStep = (props: { error?: string | null; resendAt?: Date } = {}) =>
  render(
    <OtpCodeStep
      description="We sent a code"
      onComplete={onComplete}
      onResend={onResend}
      resendAt={props.resendAt ?? new Date(Date.now() + 60_000)}
      verifying={false}
      resending={false}
      resent={false}
      error={props.error ?? null}
    />,
  );

beforeEach(() => {
  vi.useFakeTimers();
  onComplete.mockReset();
  onResend.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('OtpCodeStep', () => {
  it('reports the code once six digits are entered', () => {
    renderStep();
    fireEvent.change(screen.getByLabelText('otp'), { target: { value: '123456' } });
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('disables resend during the cooldown and enables it afterwards', async () => {
    renderStep();
    expect(screen.getByRole('button', { name: /resend in/i })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    const button = screen.getByRole('button', { name: /resend code/i });
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(1);
  });

  it('clears the entered code when an error arrives', () => {
    const { rerender } = renderStep();
    fireEvent.change(screen.getByLabelText('otp'), { target: { value: '12' } });
    rerender(
      <OtpCodeStep
        description="We sent a code"
        onComplete={onComplete}
        onResend={onResend}
        resendAt={new Date(Date.now() + 60_000)}
        verifying={false}
        resending={false}
        resent={false}
        error="Invalid verification code"
      />,
    );
    expect(screen.getByText('Invalid verification code')).toBeInTheDocument();
    expect(screen.getByLabelText<HTMLInputElement>('otp').value).toBe('');
  });
});
