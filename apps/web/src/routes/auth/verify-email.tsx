import { emailOtp } from '@repo/auth/client';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@repo/ui/components/input-otp';
import { Label } from '@repo/ui/components/label';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useCountdown } from '@repo/ui/hooks/use-countdown';
import { createFileRoute, Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { Loader2, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';

import { BRAND_NAME } from '~/lib/branding';
import { sanitizeRedirect } from '~/lib/safe-redirect';

// A resend just happened before this page loads (signup/login sent one), and each resend restarts it,
// so the button stays disabled for a minute regardless of how the user got here.
const RESEND_COOLDOWN_SECONDS = 60;

const searchSchema = z.object({
  redirect: z.string().optional(),
});

export const Route = createFileRoute('/auth/verify-email')({
  component: VerifyEmailPage,
  validateSearch: searchSchema,
});

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const { redirect } = useSearch({ from: '/auth/verify-email' });
  const email = useLocation({ select: (location) => location.state.email });
  const safeRedirect = sanitizeRedirect(redirect);

  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(() => new Date(Date.now() + RESEND_COOLDOWN_SECONDS * 1000));

  const { timeLeft } = useCountdown(resendAt);
  const canResend = timeLeft === '0s';

  if (!email) {
    return (
      <div className="flex flex-col gap-6">
        <TypewriterText as="h1" className="text-accent font-mono text-2xl font-medium" text="Verify Your Email" />
        <p className="text-text-muted font-mono text-base font-light">
          We couldn&apos;t tell which account to verify. Log in again and we&apos;ll send you a fresh code.
        </p>
        <Link
          to="/auth/login"
          search={safeRedirect ? { redirect: safeRedirect } : {}}
          className="text-accent font-mono text-[13px] font-medium underline hover:no-underline"
        >
          Back to login
        </Link>
      </div>
    );
  }

  const handleVerify = async (code: string) => {
    setVerifying(true);
    setError('');
    setResent(false);
    try {
      const res = await emailOtp.verifyEmail({ email, otp: code });
      if (res.error) {
        setError(res.error.message || 'Invalid verification code');
        setOtp('');
        return;
      }
      navigate({
        to: '/auth/setup-two-factor',
        search: safeRedirect ? { redirect: safeRedirect } : {},
      });
    } catch {
      setError('Verification failed');
      setOtp('');
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (!canResend) return;
    setResending(true);
    setError('');
    setResent(false);
    try {
      const res = await emailOtp.sendVerificationOtp({ email, type: 'email-verification' });
      if (res.error) {
        setError(res.error.message || 'Failed to resend the code');
        return;
      }
      setResent(true);
      setResendAt(new Date(Date.now() + RESEND_COOLDOWN_SECONDS * 1000));
    } catch {
      setError('Failed to resend the code');
    } finally {
      setResending(false);
    }
  };

  const resendDisabled = resending || verifying || !canResend;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col items-center gap-4">
        <div className="bg-accent/10 flex h-12 w-12 items-center justify-center">
          <MailCheck className="text-accent h-6 w-6" />
        </div>
        <TypewriterText as="h1" className="text-accent font-mono text-2xl font-medium" text="Verify Your Email" />
        <p className="text-text-muted text-center font-mono text-base font-light">
          We sent a 6-digit code to {email}. Enter it below to finish setting up your {BRAND_NAME} account.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label>Enter the 6-digit code</Label>
          <div className="flex justify-center">
            <InputOTP maxLength={6} value={otp} onChange={setOtp} onComplete={handleVerify} disabled={verifying}>
              <InputOTPGroup>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
                <InputOTPSlot index={2} />
              </InputOTPGroup>
              <span className="text-text-muted">-</span>
              <InputOTPGroup>
                <InputOTPSlot index={3} />
                <InputOTPSlot index={4} />
                <InputOTPSlot index={5} />
              </InputOTPGroup>
            </InputOTP>
          </div>
          {verifying && (
            <div className="flex justify-center">
              <Loader2 className="text-text-muted h-4 w-4 animate-spin" />
            </div>
          )}
          {error && <p className="text-destructive text-center font-mono text-sm">{error}</p>}
        </div>

        <div className="flex items-center justify-center gap-3 pt-2">
          <span className="text-text-muted font-mono text-[13px] font-light">Didn&apos;t get a code?</span>
          <button
            type="button"
            onClick={handleResend}
            disabled={resendDisabled}
            className="text-accent font-mono text-[13px] font-medium underline hover:no-underline disabled:opacity-50"
          >
            {resending
              ? 'Sending...'
              : canResend
                ? 'Resend code'
                : `Resend in ${timeLeft || `${RESEND_COOLDOWN_SECONDS}s`}`}
          </button>
        </div>
        {resent && <p className="text-status-online text-center font-mono text-[13px]">A new code is on its way.</p>}
      </div>
    </div>
  );
}
