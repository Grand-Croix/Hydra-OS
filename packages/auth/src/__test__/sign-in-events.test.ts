// Pins that a successful sign-in (and only a successful sign-in) reaches the host's onSignIn callback.
// Inspects the registered plugin on a DB-less createAuthClient; apps/api covers the EventLogService wiring.
import type { PrismaClient } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';

import { createAuthClient } from '../index';
import { SIGN_IN_COMPLETION_PATHS, type SignInEvent } from '../sign-in-events';

const PLUGIN_ID = 'sign-in-event-logging';

function signInPlugin(onSignIn?: (event: SignInEvent) => Promise<void>) {
  const auth = createAuthClient({ prismaClient: {} as PrismaClient, onSignIn });
  return auth.options.plugins?.find((candidate) => candidate.id === PLUGIN_ID);
}

function afterHook(onSignIn: (event: SignInEvent) => Promise<void>) {
  const hook = signInPlugin(onSignIn)?.hooks?.after?.[0];
  if (!hook) throw new Error(`${PLUGIN_ID} has no after hook`);
  return hook;
}

describe('sign-in event logging', () => {
  it('is registered only when onSignIn is supplied', () => {
    expect(signInPlugin(undefined)).toBeUndefined();
    expect(signInPlugin(vi.fn())).toBeDefined();
  });

  it('matches only the endpoints that can hand back a freshly authenticated session', () => {
    const { matcher } = afterHook(vi.fn());
    const matches = (path: string) => matcher({ path } as never);
    expect(matches('/sign-in/email')).toBe(true);
    expect(matches('/two-factor/verify-totp')).toBe(true);
    expect(matches('/two-factor/verify-otp')).toBe(true);
    expect(matches('/two-factor/verify-backup-code')).toBe(true);
    expect(matches('/sign-up/email')).toBe(false);
    expect(matches('/sign-in/email-otp')).toBe(false);
  });

  it('calls onSignIn with the mechanism and resolved org for a plain password sign-in', async () => {
    const onSignIn = vi.fn().mockResolvedValue(undefined);
    const ctx = {
      path: '/sign-in/email',
      context: {
        newSession: {
          user: { id: 'user-1', email: 'person@example.com' },
          session: { token: 'tok', activeOrganizationId: 'org-1' },
        },
      },
    };

    await afterHook(onSignIn).handler(ctx as never);

    expect(onSignIn).toHaveBeenCalledWith({
      userId: 'user-1',
      email: 'person@example.com',
      mechanism: 'password',
      twoFactorVerified: false,
      organizationId: 'org-1',
    });
  });

  it.each(Object.entries(SIGN_IN_COMPLETION_PATHS))(
    'tags %s with its full catalog entry %o',
    async (path, expectedTags) => {
      const onSignIn = vi.fn().mockResolvedValue(undefined);
      const ctx = {
        path,
        context: {
          newSession: {
            user: { id: 'user-path', email: 'path@example.com' },
            session: { token: 'tok', activeOrganizationId: 'org-path' },
          },
        },
      };

      await afterHook(onSignIn).handler(ctx as never);

      expect(onSignIn).toHaveBeenCalledWith(
        expect.objectContaining({ mechanism: expectedTags.mechanism, twoFactorVerified: expectedTags.twoFactorVerified }),
      );
    },
  );

  it('marks twoFactorVerified when the session came from a 2FA completion endpoint', async () => {
    const onSignIn = vi.fn().mockResolvedValue(undefined);
    const ctx = {
      path: '/two-factor/verify-totp',
      context: {
        newSession: {
          user: { id: 'user-2', email: 'other@example.com' },
          session: { token: 'tok' },
        },
      },
    };

    await afterHook(onSignIn).handler(ctx as never);

    expect(onSignIn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-2', twoFactorVerified: true, organizationId: null }),
    );
  });

  it('never fires for a failed attempt or a pending 2FA challenge (newSession is null)', async () => {
    const onSignIn = vi.fn();
    const ctx = { path: '/sign-in/email', context: { newSession: null } };

    await afterHook(onSignIn).handler(ctx as never);

    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('resolves organizationId to null for a user with no organization yet (realistic session shape)', async () => {
    const onSignIn = vi.fn().mockResolvedValue(undefined);
    const ctx = {
      path: '/sign-in/email',
      context: {
        newSession: {
          user: { id: 'user-3', email: 'third@example.com' },
          session: { activeOrganizationId: null },
        },
      },
    };

    await afterHook(onSignIn).handler(ctx as never);

    expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ organizationId: null }));
  });
});
