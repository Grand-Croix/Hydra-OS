import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

import { readActiveOrganizationId } from './active-organization.ts';

export type SignInMechanism = 'password';

export interface SignInEvent {
  userId: string;
  email: string;
  mechanism: SignInMechanism;
  /** True when this sign-in only completed after a second factor (the password step alone left
   *  `ctx.context.newSession` null while the 2FA challenge was pending). */
  twoFactorVerified: boolean;
  /** The organization the new session started in; null for a user with no memberships yet
   *  (there is nothing to attribute a sign-in event to in that case). */
  organizationId: string | null;
}

interface SignInCompletionTags {
  mechanism: SignInMechanism;
  twoFactorVerified: boolean;
}

// Endpoints that hand back a session: sign-in, plus 2FA completion (newSession is null while pending).
// A Record single-sources each path's mechanism/twoFactorVerified so matcher and handler can't drift.
export const SIGN_IN_COMPLETION_PATHS: Record<string, SignInCompletionTags> = {
  '/sign-in/email': { mechanism: 'password', twoFactorVerified: false },
  '/two-factor/verify-totp': { mechanism: 'password', twoFactorVerified: true },
  '/two-factor/verify-otp': { mechanism: 'password', twoFactorVerified: true },
  '/two-factor/verify-backup-code': { mechanism: 'password', twoFactorVerified: true },
};

/** Fires `onSignIn` once per genuine sign-in: `ctx.context.newSession` is only non-null once
 *  `setSessionCookie` has run, so a failed attempt, a pending 2FA challenge, or a sign-up never fires it. */
export const signInEventLogging = (onSignIn: (event: SignInEvent) => Promise<void>) =>
  ({
    id: 'sign-in-event-logging',
    hooks: {
      after: [
        {
          matcher: (ctx) => (ctx.path ? ctx.path in SIGN_IN_COMPLETION_PATHS : false),
          handler: createAuthMiddleware(async (ctx) => {
            const session = ctx.context.newSession;
            if (!session) return;
            const tags = ctx.path ? SIGN_IN_COMPLETION_PATHS[ctx.path] : undefined;
            if (!tags) return;

            const organizationId = readActiveOrganizationId(session.session);

            await onSignIn({
              userId: session.user.id,
              email: session.user.email,
              mechanism: tags.mechanism,
              twoFactorVerified: tags.twoFactorVerified,
              organizationId,
            });
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
