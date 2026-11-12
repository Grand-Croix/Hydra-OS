import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

// `revokeSessionsOnPasswordReset` is read only by the reset routes; /change-password revokes sessions
// only when the body opts in, so force the flag server-side for every caller.
export const revokeOtherSessionsOnPasswordChange = () =>
  ({
    id: 'revoke-sessions-on-password-change',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/change-password',
          handler: createAuthMiddleware(async (ctx) => ({
            context: {
              body: {
                ...(typeof ctx.body === 'object' && ctx.body !== null ? ctx.body : {}),
                revokeOtherSessions: true,
              },
            },
          })),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
