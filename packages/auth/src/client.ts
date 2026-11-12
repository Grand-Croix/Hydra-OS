import { ssoClient } from '@better-auth/sso/client';
import { API_PREFIX } from '@repo/api-client';
import type { BetterAuthClientPlugin } from 'better-auth/client';
import { adminClient, emailOTPClient, inferAdditionalFields, twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import type { AuthClient } from './index.ts';
import type {
  SignUpCompleteBody,
  SignUpCompleteResponse,
  SignUpModeResponse,
  SignUpRequestCodeBody,
  SignUpRequestCodeResponse,
} from './sign-up-schemas.ts';

export {
  MAX_PASSWORD_LENGTH,
  SIGN_UP_CODE_EXPIRES_IN_SECONDS,
  SIGN_UP_CODE_RESEND_COOLDOWN_SECONDS,
  SIGN_UP_PASSWORD_ERROR_CODES,
} from './sign-up-schemas.ts';

const signUpVerificationClient = () =>
  ({
    id: 'sign-up-verification',
    getActions: ($fetch) => ({
      getSignUpMode: () => $fetch<SignUpModeResponse>('/sign-up/mode', { method: 'GET' }),
      requestSignUpCode: (body: SignUpRequestCodeBody) =>
        $fetch<SignUpRequestCodeResponse>('/sign-up/request-code', { method: 'POST', body }),
      completeSignUp: (body: SignUpCompleteBody) =>
        $fetch<SignUpCompleteResponse>('/sign-up/complete', {
          method: 'POST',
          body,
        }),
    }),
  }) satisfies BetterAuthClientPlugin;

export const authClient = createAuthClient({
  basePath: `${API_PREFIX}/auth`,
  fetchOptions: {
    onError: async (context) => {
      if (context.response.status === 429) {
        const retryAfter = context.response.headers.get('X-Retry-After');
        throw new Error(
          retryAfter
            ? `Too many requests. Please try again in ${retryAfter} seconds.`
            : 'Too many requests. Please try again later.',
        );
      }
    },
  },
  plugins: [
    adminClient(),
    emailOTPClient(),
    twoFactorClient({
      onTwoFactorRedirect() {
        const url = new URL('/auth/two-factor', window.location.origin);
        const redirect = new URLSearchParams(window.location.search).get('redirect');
        if (redirect) url.searchParams.set('redirect', redirect);
        window.location.href = url.toString();
      },
    }),
    ssoClient(),
    signUpVerificationClient(),
    inferAdditionalFields<AuthClient>(),
  ],
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  getSession,
  admin,
  twoFactor,
  emailOtp,
  requestPasswordReset,
  resetPassword,
  revokeOtherSessions,
  getSignUpMode,
  requestSignUpCode,
  completeSignUp,
} = authClient;
