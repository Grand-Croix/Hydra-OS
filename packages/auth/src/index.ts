import { apiKey } from '@better-auth/api-key';
import { API_KEY_MAX_EXPIRES_IN_DAYS, API_KEY_MIN_EXPIRES_IN_DAYS, API_PREFIX } from '@repo/api-client';
import { PrismaClient } from '@repo/database';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { emailOTP, organization, twoFactor } from 'better-auth/plugins';

import { prismaActiveOrganizationSource, resolveActiveOrganizationId } from './active-organization.ts';
import { deriveUserName } from './name.ts';
import { breachedPasswordCheck, MIN_PASSWORD_LENGTH } from './password-policy.ts';
import { comparePassword, hashPassword } from './password.ts';

export {
  isGrantableApiKeyPermission,
  parseApiKeyPermissions,
  parseApiKeyPermissionScope,
  permissionKeysToRecord,
  resolveEffectiveApiKeyPermissions,
} from './api-key-permissions.ts';
export type { ApiKeyPermissionScope } from './api-key-permissions.ts';
export { MIN_PASSWORD_LENGTH } from './password-policy.ts';
export { BCRYPT_MAX_PASSWORD_BYTES, comparePassword, hashPassword } from './password.ts';
export { deriveUserName };

export interface SecondaryStorage {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: string, ttl?: number) => Promise<void>;
  delete: (key: string) => Promise<void>;
}

export type EmailVerificationOtpType = 'sign-in' | 'email-verification' | 'forget-password' | 'change-email';

// OTP lifetime in seconds; passed to the plugin and forwarded to the host callback so it can render an expiry the plugin doesn't expose to the caller.
const EMAIL_OTP_EXPIRES_IN_SECONDS = 300;

export interface CreateAuthClientOptions {
  prismaClient: PrismaClient;
  trustedOrigins?: string[];
  secondaryStorage?: SecondaryStorage;
  sendResetPassword?: (data: { user: { email: string; name: string }; url: string; token: string }) => Promise<void>;
  sendVerificationOtp?: (data: {
    email: string;
    otp: string;
    type: EmailVerificationOtpType;
    expiresIn: number;
  }) => Promise<void>;
  /** Local-dev/automation only: trust every origin and disable CSRF. Passed explicitly by the host — this package never reads `process.env`, so the decision can't bypass the host's safety checks (apps/api/src/common/local-simulation.ts). */
  relaxOrigins?: boolean;
  /** Overrides {@link MIN_PASSWORD_LENGTH}; the host only lowers it under its auth-bypass policy. */
  minPasswordLength?: number;
  /** Local-dev/automation only: skip the Have I Been Pwned lookup, so seeding and e2e can reuse well-known passwords. */
  relaxBreachCheck?: boolean;
  /** Local-dev/automation only: drop the email-verification gate (and its sign-up OTP mail) so seeding and e2e can sign in immediately. Gated by the host's auth-bypass policy — never relaxed in production. */
  relaxEmailVerification?: boolean;
  /** Local-dev/automation only: disable the rate limiter (parallel e2e workers trip the 5-per-minute sign-up cap). Gated by the host's auth-bypass policy — never relaxed in production. */
  relaxRateLimit?: boolean;
}

// Server-stamped header carrying Express's resolved `req.ip`. Better Auth would otherwise trust the client-spoofable leftmost `x-forwarded-for`/`cf-connecting-ip`; keying the limiter solely on this header makes the host-resolved IP the source of truth (see apps/api/src/auth/auth.controller.ts).
export const INTERNAL_CLIENT_IP_HEADER = 'x-brokkr-client-ip';

export const IP_ADDRESS_HEADERS: string[] = [INTERNAL_CLIENT_IP_HEADER];

export const createAuthClient = ({
  prismaClient,
  trustedOrigins = ['http://localhost:5173', 'http://localhost:3000'],
  secondaryStorage,
  sendResetPassword,
  sendVerificationOtp,
  relaxOrigins = false,
  minPasswordLength,
  relaxBreachCheck = false,
  relaxEmailVerification = false,
  relaxRateLimit = false,
}: CreateAuthClientOptions) => {
  const activeOrganizationSource = prismaActiveOrganizationSource(prismaClient);
  return betterAuth({
    basePath: `${API_PREFIX}/auth`,
    advanced: {
      ipAddress: {
        ipAddressHeaders: IP_ADDRESS_HEADERS,
      },
      ...(relaxOrigins ? { disableCSRFCheck: true } : {}),
    },
    database: prismaAdapter(prismaClient, {
      provider: 'postgresql',
    }),
    trustedOrigins: relaxOrigins ? ['*'] : trustedOrigins,
    secondaryStorage,
    // Encrypt OAuth access/refresh tokens at rest; a backstop for the upcoming customer SSO providers.
    account: { encryptOAuthTokens: true },
    // Hash reset-password tokens and OTP identifiers at rest so a leaked DB row can't be replayed.
    verification: { storeIdentifier: 'hashed' },
    // Deliberately the only brake on credential guessing: per-account lockout hands anyone who knows an
    // email address a denial-of-service primitive. Revisit with a CAPTCHA on /sign-in/email instead.
    rateLimit: {
      enabled: !relaxRateLimit,
      window: 60,
      max: 100,
      ...(secondaryStorage ? { storage: 'secondary-storage' as const } : {}),
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 60, max: 5 },
        '/forget-password': { window: 60, max: 3 },
        '/request-password-reset': { window: 60, max: 3 },
      },
    },
    user: {
      additionalFields: {
        firstName: {
          type: 'string',
          required: true,
        },
        lastName: {
          type: 'string',
          required: true,
        },
      },
    },
    session: {
      storeSessionInDatabase: true,
      additionalFields: {
        activeOrganizationId: {
          type: 'string',
          required: false,
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      maxPasswordLength: 72,
      requireEmailVerification: !relaxEmailVerification,
      revokeSessionsOnPasswordReset: true,
      minPasswordLength: minPasswordLength ?? MIN_PASSWORD_LENGTH,
      password: {
        hash: async (password) => hashPassword(password),
        verify: async ({ hash, password }) => comparePassword(password, hash),
      },
      sendResetPassword: sendResetPassword
        ? async (data) => {
            await sendResetPassword({
              user: { email: data.user.email, name: data.user.name },
              url: data.url,
              token: data.token,
            });
          }
        : undefined,
    },
    databaseHooks: {
      // encryptOAuthTokens never covers idToken (a signed identity JWT) in 1.6.23, and nothing reads it back, so
      // drop it on every account write; access/refresh tokens stay, encrypted, for future customer SSO (REN-981).
      account: {
        create: { before: async (account) => ({ data: { ...account, idToken: null } }) },
        update: { before: async (account) => ({ data: { ...account, idToken: null } }) },
      },
      session: {
        create: {
          before: async (session) => {
            const user = await prismaClient.user.findUnique({
              where: { id: session.userId },
              select: { banned: true, banExpires: true },
            });
            if (user?.banned && (!user.banExpires || user.banExpires > new Date())) {
              throw new APIError('FORBIDDEN', {
                message: 'There is an issue with your account, please contact support',
              });
            }
            // start the session in an organization, so the first requests after sign-in pass the guard
            // instead of failing until the client picks one
            const provided =
              'activeOrganizationId' in session && typeof session.activeOrganizationId === 'string'
                ? session.activeOrganizationId
                : null;
            const activeOrganizationId =
              provided ?? (await resolveActiveOrganizationId(activeOrganizationSource, session.userId));
            return { data: { ...session, activeOrganizationId } };
          },
        },
      },
      user: {
        create: {
          before: async (user) => {
            const { firstName, lastName } = deriveUserName(user);
            return {
              data: {
                ...user,
                firstName,
                lastName,
              },
            };
          },
        },
      },
    },
    plugins: [
      organization({
        allowUserToCreateOrganization: true,
        disableOrganizationDeletion: true,
      }),
      apiKey({
        defaultPrefix: 'brk_',
        enableMetadata: true,
        keyExpiration: { minExpiresIn: API_KEY_MIN_EXPIRES_IN_DAYS, maxExpiresIn: API_KEY_MAX_EXPIRES_IN_DAYS },
        rateLimit: {
          enabled: true,
          timeWindow: 60 * 1000,
          maxRequests: 100,
        },
        schema: {
          apikey: {
            modelName: 'apiKey',
            fields: {
              referenceId: 'userId',
            },
          },
        },
      }),
      twoFactor({
        issuer: 'Brokkr',
      }),
      ...(relaxBreachCheck ? [] : [breachedPasswordCheck()]),
      emailOTP({
        expiresIn: EMAIL_OTP_EXPIRES_IN_SECONDS,
        // Hash the OTP value at rest; verification compares hashes, so a leaked row can't be replayed.
        storeOTP: 'hashed',
        sendVerificationOnSignUp: !relaxEmailVerification,
        overrideDefaultEmailVerification: true,
        // Otherwise POST /sign-in/email-otp mints a passwordless user on no match, skipping
        // minPasswordLength and the breach check. Nothing here calls type:"sign-in".
        disableSignUp: true,
        // Per-IP backstop for the unauthenticated resend on /auth/verify-email (matches the plugin
        // default; pinned so a library change can't loosen it). The client also enforces a cooldown.
        rateLimit: { window: 60, max: 3 },
        sendVerificationOTP: async ({ email, otp, type }) => {
          await sendVerificationOtp?.({ email, otp, type, expiresIn: EMAIL_OTP_EXPIRES_IN_SECONDS });
        },
      }),
    ],
  });
};

export type AuthClient = ReturnType<typeof createAuthClient>;
export type Session = AuthClient['$Infer']['Session'];
type VerifyApiKeyResult = Awaited<ReturnType<AuthClient['api']['verifyApiKey']>>;
type BaseApiKey = NonNullable<VerifyApiKeyResult['key']>;

export type APIKey = BaseApiKey & {
  organizationId: string;
};
