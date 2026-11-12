import { emailOtp } from '@repo/auth/client';

export async function sendVerificationCode(email: string): Promise<string | undefined> {
  try {
    const response = await emailOtp.sendVerificationOtp({
      email: email.trim().toLowerCase(),
      type: 'email-verification',
    });
    return response.error ? response.error.message || 'Failed to send the code' : undefined;
  } catch {
    return 'Failed to send the code';
  }
}
