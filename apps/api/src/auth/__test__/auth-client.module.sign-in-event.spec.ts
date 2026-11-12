import { RequestSource } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { buildOnSignIn } from '../auth-client.module';

function build() {
  const eventLog = { recordBestEffort: vi.fn().mockResolvedValue(undefined) };
  const contextService = {
    requestFields: vi.fn().mockReturnValue({
      method: 'POST',
      path: '/api/v1/auth/sign-in/email',
      ipAddress: '203.0.113.9',
      userAgent: 'vitest',
    }),
    requestId: 'req-1',
  };
  return { eventLog, contextService, onSignIn: buildOnSignIn(eventLog as never, contextService as never) };
}

describe('buildOnSignIn', () => {
  it('writes a durable EVIDENCE/BEST_EFFORT session.signed-in event tagged with the mechanism', async () => {
    const { eventLog, onSignIn } = build();

    await onSignIn({
      userId: 'user-1',
      email: 'person@example.com',
      mechanism: 'password',
      twoFactorVerified: false,
      organizationId: 'org-1',
    });

    expect(eventLog.recordBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        tier: 'EVIDENCE',
        durability: 'BEST_EFFORT',
        resource: 'session',
        action: 'signed-in',
        actionKey: 'session.signed-in',
        actorType: RequestSource.UI,
        actorId: 'user-1',
        actorLabel: 'person@example.com',
        apiKeyId: null,
        apiKeyLabel: null,
        method: 'POST',
        path: '/api/v1/auth/sign-in/email',
        ipAddress: '203.0.113.9',
        userAgent: 'vitest',
        targetId: 'user-1',
        targetLabel: 'person@example.com',
        outcome: 'SUCCEEDED',
        requestId: 'req-1',
        metadata: { mechanism: 'password', twoFactorVerified: false },
      }),
    );
  });

  it('tags a 2FA-completed sign-in distinctly from a plain password sign-in', async () => {
    const { eventLog, onSignIn } = build();

    await onSignIn({
      userId: 'user-2',
      email: 'two-factor@example.com',
      mechanism: 'password',
      twoFactorVerified: true,
      organizationId: 'org-1',
    });

    expect(eventLog.recordBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { mechanism: 'password', twoFactorVerified: true } }),
    );
  });

  it('skips logging when the user has no organization yet', async () => {
    const { eventLog, onSignIn } = build();

    await onSignIn({
      userId: 'user-3',
      email: 'brand-new@example.com',
      mechanism: 'password',
      twoFactorVerified: false,
      organizationId: null,
    });

    expect(eventLog.recordBestEffort).not.toHaveBeenCalled();
  });
});
