import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailService } from 'src/email/email.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { buildSendVerificationOtp } from 'src/auth/auth-client.module';

const findUnique = vi.fn();
const emailVerification = vi.fn();

const prismaClient = { user: { findUnique } } as unknown as PrismaClient;
const emailService = { send: { emailVerification } } as unknown as EmailService;

const send = buildSendVerificationOtp(prismaClient, emailService);

beforeEach(() => {
  findUnique.mockReset();
  emailVerification.mockReset().mockResolvedValue(undefined);
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-23T12:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('buildSendVerificationOtp', () => {
  it('greets the account holder by first name and derives the expiry from expiresIn', async () => {
    findUnique.mockResolvedValue({ firstName: 'Ada' });

    await send({ email: 'ada@example.com', otp: '123456', type: 'email-verification', expiresIn: 300 });

    expect(findUnique).toHaveBeenCalledWith({ where: { email: 'ada@example.com' }, select: { firstName: true } });
    expect(emailVerification).toHaveBeenCalledWith({
      email: 'ada@example.com',
      code: '123456',
      firstName: 'Ada',
      expirationDate: new Date('2026-09-23T12:05:00.000Z').toUTCString(),
    });
  });

  it("falls back to 'there' when the user has no first name on record", async () => {
    findUnique.mockResolvedValue(null);

    await send({ email: 'ghost@example.com', otp: '654321', type: 'email-verification', expiresIn: 120 });

    expect(emailVerification).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'there', expirationDate: new Date('2026-09-23T12:02:00.000Z').toUTCString() }),
    );
  });

  it('skips and warns for a non email-verification OTP type instead of sending mail', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await send({ email: 'ada@example.com', otp: '123456', type: 'sign-in', expiresIn: 300 });

    expect(findUnique).not.toHaveBeenCalled();
    expect(emailVerification).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('sign-in'));
  });

  it('propagates a failure looking up the account holder', async () => {
    findUnique.mockRejectedValue(new Error('db down'));

    await expect(send({ email: 'ada@example.com', otp: '123456', type: 'email-verification', expiresIn: 300 })).rejects.toThrow(
      'db down',
    );
    expect(emailVerification).not.toHaveBeenCalled();
  });

  it('propagates a failure sending the verification email', async () => {
    findUnique.mockResolvedValue({ firstName: 'Ada' });
    emailVerification.mockRejectedValue(new Error('smtp down'));

    await expect(send({ email: 'ada@example.com', otp: '123456', type: 'email-verification', expiresIn: 300 })).rejects.toThrow(
      'smtp down',
    );
  });
});
