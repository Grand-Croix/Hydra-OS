// Proves: under relaxed verification, the legacy sign-up route refuses a registered address with better-auth's own 422.
// Setup: the real better-auth handler over an in-memory fake Prisma client; email callbacks are mocks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAuthClient, type CreateAuthClientOptions } from '../index';
import { buildDatabase, type Tables } from './sso-fake-database';

function fakePrisma() {
  const tables: Tables = {
    user: [],
    account: [],
    session: [],
    verification: [],
    member: [],
    ssoProvider: [],
    invitation: [],
  };
  return buildDatabase(tables, { user: { image: null, emailVerified: false, twoFactorEnabled: false } });
}

const ORIGIN = 'http://localhost:3000';

function setup(overrides: Partial<CreateAuthClientOptions> = {}) {
  const prisma = fakePrisma();
  const sendVerificationOtp = vi.fn(async () => {});
  const sendExistingAccountNotice = vi.fn(async () => {});
  const auth = createAuthClient({
    prismaClient: prisma,
    relaxBreachCheck: true,
    relaxRateLimit: true,
    sendVerificationOtp,
    sendExistingAccountNotice,
    ...overrides,
  });
  const signUp = async (email: string, password: string) => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/v1/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ email, password, name: 'Ada Lovelace', firstName: 'Ada', lastName: 'Lovelace' }),
      }),
    );
    const body: unknown = await response.json();
    return { status: response.status, setCookie: response.headers.get('set-cookie'), body };
  };
  return { prisma, sendVerificationOtp, sendExistingAccountNotice, signUp };
}

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_SECRET', 'x'.repeat(40));
  vi.stubEnv('BETTER_AUTH_URL', ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sign-up with an already registered email under relaxed verification', () => {
  it('refuses with better-auth’s own 422 and sends no notice', async () => {
    const { prisma, sendExistingAccountNotice, signUp } = setup({ relaxEmailVerification: true });
    await prisma.user.create({
      data: {
        id: 'existing-user',
        email: 'ada@example.com',
        name: 'Ada Lovelace',
        firstName: 'Ada',
        lastName: 'Lovelace',
      },
    });

    const duplicate = await signUp('ada@example.com', 'a different long passphrase');

    expect(duplicate.status).toBe(422);
    expect(duplicate.body).toMatchObject({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' });
    expect(sendExistingAccountNotice).not.toHaveBeenCalled();
  });
});
