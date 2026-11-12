import { describe, expect, it } from 'vitest';
import { createAuthClient } from '../index';
import { MAIN_APP_PERMISSIONS } from '../rbac/main-app-permissions';
import { buildDatabase, ORIGIN, providerRow, type Row, type Tables } from './sso-fake-database';

const SSO_REQUIRED_MESSAGE = 'Your organization requires SSO sign-in. Use Sign in with SSO.';
const MEMBER_EMAIL = 'member@acme.test';
const OWNER_EMAIL = 'owner@acme.test';
const ORIGINAL_HASH = 'original-password-hash';

const rolePermissions = (grants: { resource: string; action: string }[]) =>
  grants.map((permission) => ({ permission }));

const userRow = (id: string, email: string): Row => ({
  id,
  email,
  emailVerified: true,
  name: id,
  firstName: id,
  lastName: id,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
});

const credentialRow = (userId: string): Row => ({
  id: `cred-${userId}`,
  userId,
  providerId: 'credential',
  accountId: userId,
  password: ORIGINAL_HASH,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
});

const memberRow = (userId: string, grants: { resource: string; action: string }[]): Row => ({
  id: `member-${userId}`,
  userId,
  organizationId: 'org-1',
  deletedAt: null,
  assignedRole: { rolePermissions: rolePermissions(grants) },
});

// Drives the real request-password-reset and reset-password handlers: the reset token is captured from the
// email callback and redeemed over HTTP, exactly as an unauthenticated caller would.
const resetPassword = async (email: string) => {
  const tables: Tables = {
    user: [userRow('member-user', MEMBER_EMAIL), userRow('owner-user', OWNER_EMAIL)],
    account: [credentialRow('member-user'), credentialRow('owner-user')],
    session: [],
    verification: [],
    invitation: [],
    member: [
      memberRow('member-user', [{ resource: 'device', action: 'read' }]),
      memberRow(
        'owner-user',
        MAIN_APP_PERMISSIONS.map(({ resource, action }) => ({ resource, action })),
      ),
    ],
    ssoProvider: [providerRow({ domain: 'acme.test', organizationId: 'org-1', enabled: true, required: true })],
  };
  const sentTokens: string[] = [];
  const auth = createAuthClient({
    prismaClient: buildDatabase(tables),
    relaxRateLimit: true,
    relaxBreachCheck: true,
    sendResetPassword: async ({ token }) => {
      sentTokens.push(token);
    },
  });
  const post = (path: string, body: Row) =>
    auth.handler(
      new Request(`${ORIGIN}/api/v1/auth/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify(body),
      }),
    );

  const requested = await post('request-password-reset', { email });
  const token = sentTokens[0];
  if (!token) throw new Error(`no reset email was sent (request-password-reset answered ${requested.status})`);
  const redeemed = await post('reset-password', { newPassword: 'a-brand-new-password-42', token });
  const hashOf = (userId: string) => tables['account']?.find((a) => a['userId'] === userId)?.['password'];
  return { redeemed, body: await redeemed.clone().json(), hashOf };
};

describe('required-SSO mode and password-reset token redemption', () => {
  it('rejects redeeming a real reset token for a non-owner member of a required-SSO org, leaving the password untouched', async () => {
    const { redeemed, body, hashOf } = await resetPassword(MEMBER_EMAIL);

    // Defect: the gate looks the token up by its plaintext identifier, but verification identifiers are stored
    // hashed, so the lookup misses and the reset is allowed (200) and rotates Account.password.
    expect(
      { status: redeemed.status, message: body.message, passwordRotated: hashOf('member-user') !== ORIGINAL_HASH },
      'required-SSO member password reset must be blocked with 403 and must not rotate the credential',
    ).toEqual({ status: 403, message: SSO_REQUIRED_MESSAGE, passwordRotated: false });
  });

  it('still lets an owner-capable member redeem a reset token', async () => {
    const { redeemed, hashOf } = await resetPassword(OWNER_EMAIL);

    expect(redeemed.status).toBe(200);
    expect(hashOf('owner-user')).not.toBe(ORIGINAL_HASH);
  });
});
