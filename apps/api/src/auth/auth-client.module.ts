import { Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import { createAuthClient, type EmailVerificationOtpType, type SecondaryStorage } from '@repo/auth';
import { ContextModule } from 'src/common/context/context.module';
import { BYPASS_MIN_PASSWORD_LENGTH, resolveAuthBypassPolicy } from 'src/common/local-simulation';
import { EmailModule } from 'src/email/email.module';
import { EmailService } from 'src/email/email.service';
import { PrismaModule } from 'src/prisma';
import { PrismaClient } from 'src/prisma/prisma.client';
import { AuthRepository } from './auth.repo';
import { createRedisSecondaryStorage, type RedisSecondaryStorageHandle } from './redis-secondary-storage';

const AUTH_SESSION_CACHE_HANDLE = 'AUTH_SESSION_CACHE_HANDLE';

// BASE_URL is the API origin, so better-auth roots the emailed link and its relative callback there; WEB_BASE_URL is where a person can actually open them.
export function toWebOriginResetLink(url: string, env: NodeJS.ProcessEnv = process.env): string {
  const webBaseUrl = env.WEB_BASE_URL?.trim();
  if (!webBaseUrl) return url;
  try {
    const webOrigin = new URL(webBaseUrl).origin;
    const link = new URL(url);
    const callbackUrl = link.searchParams.get('callbackURL');
    if (callbackUrl) link.searchParams.set('callbackURL', new URL(callbackUrl, webOrigin).href);
    return new URL(`${link.pathname}${link.search}${link.hash}`, webOrigin).href;
  } catch {
    return url;
  }
}

const sendVerificationOtpLogger = new Logger('AuthClientModule');

// The OTP callback only hands the plugin the address; the greeting name and human-readable expiry
// are looked up/derived here. Extracted so both can be tested without booting better-auth.
export function buildSendVerificationOtp(prismaClient: PrismaClient, emailService: EmailService) {
  return async ({
    email,
    otp,
    type,
    expiresIn,
  }: {
    email: string;
    otp: string;
    type: EmailVerificationOtpType;
    expiresIn: number;
  }) => {
    // Only email-verification is generated today; skip loudly if a future flow routes another type here
    // through the plugin's single callback, so it can't silently send a mis-themed verification email.
    if (type !== 'email-verification') {
      sendVerificationOtpLogger.warn(`ignoring unsupported OTP type '${type}'; no email template is wired for it`);
      return;
    }
    const user = await prismaClient.user.findUnique({ where: { email }, select: { firstName: true } });
    await emailService.send.emailVerification({
      email,
      code: otp,
      firstName: user?.firstName || 'there',
      expirationDate: new Date(Date.now() + expiresIn * 1000).toUTCString(),
    });
  };
}

export function deriveTrustedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins: string[] = [];

  for (const candidate of [env.BASE_URL?.trim(), env.WEB_BASE_URL?.trim()]) {
    if (!candidate) continue;
    try {
      origins.push(new URL(candidate).origin);
    } catch {
      origins.push(candidate);
    }
  }

  origins.push(
    ...(env.BETTER_AUTH_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );

  origins.push('http://localhost:5173', 'http://localhost:3000');

  return [...new Set(origins)];
}

@Module({
  imports: [PrismaModule, ContextModule, EmailModule],
  providers: [
    AuthRepository,
    {
      provide: AUTH_SESSION_CACHE_HANDLE,
      useFactory: (): RedisSecondaryStorageHandle | null => createRedisSecondaryStorage() ?? null,
    },
    {
      provide: 'AUTH_SESSION_CACHE',
      useFactory: (handle: RedisSecondaryStorageHandle | null): SecondaryStorage | null => handle?.storage ?? null,
      inject: [AUTH_SESSION_CACHE_HANDLE],
    },
    {
      provide: 'AUTH_CLIENT',
      useFactory: (prismaClient: PrismaClient, emailService: EmailService, sessionCache: SecondaryStorage | null) => {
        const bypass = resolveAuthBypassPolicy();
        return createAuthClient({
          prismaClient,
          secondaryStorage: sessionCache ?? undefined,
          relaxOrigins: bypass.relaxOrigins,
          trustedOrigins: deriveTrustedOrigins(),
          minPasswordLength: bypass.relaxPasswordPolicy ? BYPASS_MIN_PASSWORD_LENGTH : undefined,
          relaxBreachCheck: bypass.relaxPasswordPolicy,
          relaxEmailVerification: bypass.relaxEmailVerification,
          relaxRateLimit: bypass.relaxRateLimit,
          sendResetPassword: async ({ user, url }) => {
            const firstName = user.name?.split(' ')[0] || 'there';
            await emailService.send.passwordReset({
              email: user.email,
              firstName,
              url: toWebOriginResetLink(url),
            });
          },
          sendVerificationOtp: buildSendVerificationOtp(prismaClient, emailService),
        });
      },
      inject: [PrismaClient, EmailService, 'AUTH_SESSION_CACHE'],
    },
  ],
  exports: ['AUTH_CLIENT', 'AUTH_SESSION_CACHE', AuthRepository],
})
export class AuthClientModule implements OnModuleDestroy {
  constructor(
    @Inject(AUTH_SESSION_CACHE_HANDLE)
    private readonly sessionCacheHandle: RedisSecondaryStorageHandle | null,
  ) {}

  async onModuleDestroy() {
    await this.sessionCacheHandle?.close();
  }
}
