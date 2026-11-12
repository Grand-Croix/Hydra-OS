import { emailOtp, getSession, getSignUpMode, SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS } from '@repo/auth/client';
import { Button } from '@repo/ui/components/button';
import { Input } from '@repo/ui/components/input';
import { Label } from '@repo/ui/components/label';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { createFileRoute, Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { z } from 'zod';

import { OtpCodeStep } from '~/components/auth/otp-code-step';
import { BRAND_NAME } from '~/lib/branding';
import { sanitizeRedirect } from '~/lib/safe-redirect';
import { sendVerificationCode } from '~/lib/send-verification-code';

// A resend just happened before this page loads (signup/login sent one), and each resend restarts it,
// so the button stays disabled for a minute regardless of how the user got here.
const RESEND_COOLDOWN_SECONDS = SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS;

const searchSchema = z.object({
  redirect: z.string().optional(),
  email: z.string().email().optional(),
  sso: z.boolean().optional(),
});

export const Route = createFileRoute('/auth/verify-email')({
  component: VerifyEmailPage,
  validateSearch: searchSchema,
});

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const { redirect, email: prefillEmail, sso } = useSearch({ from: '/auth/verify-email' });
  const stateEmail = useLocation({ select: (location) => location.state.email });
  const safeRedirect = sanitizeRedirect(redirect);
  const [requestedEmail, setRequestedEmail] = useState<string | undefined>(undefined);
  const email = stateEmail ?? requestedEmail;
  const [emailUnavailable, setEmailUnavailable] = useState(false);

  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(() => new Date(Date.now() + RESEND_COOLDOWN_SECONDS * 1000));
  const restartCooldown = () => setResendAt(new Date(Date.now() + RESEND_COOLDOWN_SECONDS * 1000));

  useEffect(() => {
    let cancelled = false;
    getSignUpMode()
      .then((response) => {
        if (!cancelled && response.data?.mode === 'unavailable') setEmailUnavailable(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (emailUnavailable) {
    return (
      <div className="flex flex-col gap-6">
        <TypewriterText as="h1" className="text-accent font-mono text-2xl font-medium" text="Verify Your Email" />
        <p className="text-text-muted font-mono text-base font-light">
          This server has no email delivery configured, so we can&apos;t send a verification code. Ask an administrator
          to verify your account.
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

  if (!email) {
    return (
      <RequestCodeForm
        initialEmail={prefillEmail ?? ''}
        safeRedirect={safeRedirect}
        onSent={(address) => {
          setRequestedEmail(address);
          restartCooldown();
        }}
      />
    );
  }

  const handleVerify = async (code: string) => {
    setVerifying(true);
    setError(null);
    setResent(false);
    try {
      const res = await emailOtp.verifyEmail({ email, otp: code });
      if (res.error) {
        setError(res.error.message || 'Invalid verification code');
        return;
      }
      const loginSearch = safeRedirect ? { redirect: safeRedirect } : {};
      if (sso) {
        navigate({ to: '/auth/login', search: { ssoEmail: email, verified: true, ...loginSearch } });
        return;
      }
      const session = await getSession();
      if (!session.data?.user) {
        navigate({ to: '/auth/login', search: { verified: true, ...loginSearch } });
        return;
      }
      navigate({ to: '/auth/setup-two-factor', search: loginSearch });
    } catch {
      setError('Verification failed');
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    setResent(false);
    const failure = await sendVerificationCode(email);
    setResending(false);
    if (failure) {
      setError(failure);
      return;
    }
    setResent(true);
    restartCooldown();
  };

  return (
    <OtpCodeStep
      description={`We sent a 6-digit code to ${email}. Enter it below to finish setting up your ${BRAND_NAME} account.`}
      onComplete={handleVerify}
      onResend={handleResend}
      resendAt={resendAt}
      verifying={verifying}
      resending={resending}
      resent={resent}
      error={error}
    />
  );
}

function RequestCodeForm({
  initialEmail,
  safeRedirect,
  onSent,
}: {
  initialEmail: string;
  safeRedirect: string | undefined;
  onSent: (email: string) => void;
}) {
  const [address, setAddress] = useState(initialEmail);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const handleSend = async () => {
    const target = address.trim().toLowerCase();
    if (!z.string().email().safeParse(target).success) {
      setError('Enter a valid email address');
      return;
    }
    setSending(true);
    setError('');
    const failure = await sendVerificationCode(target);
    setSending(false);
    if (failure) {
      setError(failure);
      return;
    }
    onSent(target);
  };

  return (
    <div className="flex flex-col gap-6">
      <TypewriterText as="h1" className="text-accent font-mono text-2xl font-medium" text="Verify Your Email" />
      <p className="text-text-muted font-mono text-base font-light">
        Enter the email address you signed up with and we&apos;ll send you a fresh 6-digit code. You can come back to
        this step at any time.
      </p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="verify-email-address">Email address</Label>
        <Input
          id="verify-email-address"
          type="email"
          value={address}
          disabled={sending}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="Enter your email here"
        />
        {error && <p className="text-destructive font-mono text-sm">{error}</p>}
      </div>
      <Button type="button" className="w-full" disabled={sending} onClick={handleSend}>
        {sending ? 'Sending...' : 'Send code'}
      </Button>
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
