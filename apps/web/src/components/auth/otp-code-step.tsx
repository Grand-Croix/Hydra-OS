import { SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS } from '@repo/auth/client';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@repo/ui/components/input-otp';
import { Label } from '@repo/ui/components/label';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useCountdown } from '@repo/ui/hooks/use-countdown';
import { Loader2, MailCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

interface OtpCodeStepProps {
  description: ReactNode;
  onComplete: (code: string) => void;
  onResend: () => void;
  resendAt: Date;
  verifying: boolean;
  resending: boolean;
  resent: boolean;
  error: string | null;
  children?: ReactNode;
}

export function OtpCodeStep({
  description,
  onComplete,
  onResend,
  resendAt,
  verifying,
  resending,
  resent,
  error,
  children,
}: OtpCodeStepProps) {
  const [otp, setOtp] = useState('');
  const { timeLeft } = useCountdown(resendAt);
  const canResend = timeLeft === '0s';

  useEffect(() => {
    if (error) setOtp('');
  }, [error]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col items-center gap-4">
        <div className="bg-accent/10 flex h-12 w-12 items-center justify-center">
          <MailCheck className="text-accent h-6 w-6" />
        </div>
        <TypewriterText as="h1" className="text-accent font-mono text-2xl font-medium" text="Verify Your Email" />
        <p className="text-text-muted text-center font-mono text-base font-light">{description}</p>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label>Enter the 6-digit code</Label>
          <div className="flex justify-center">
            <InputOTP maxLength={6} value={otp} onChange={setOtp} onComplete={onComplete} disabled={verifying}>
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
            onClick={onResend}
            disabled={resending || verifying || !canResend}
            className="text-accent font-mono text-[13px] font-medium underline hover:no-underline disabled:opacity-50"
          >
            {resending
              ? 'Sending...'
              : canResend
                ? 'Resend code'
                : `Resend in ${timeLeft || `${SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS}s`}`}
          </button>
        </div>
        {resent && <p className="text-status-online text-center font-mono text-[13px]">A new code is on its way.</p>}
        {children}
      </div>
    </div>
  );
}
