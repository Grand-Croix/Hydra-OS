// Sends one provider row through the password gate of @repo/sso and through the session gate of the hub guard.
// One fake client applies the `where` of each gate to the row, for an owner who is not the break-glass account.
import { HttpException, HttpStatus } from '@nestjs/common';
import { createPrismaClientOptions } from '@repo/database';
import { rejectSsoRequiredPasswordAuth } from '@repo/sso';
import { isRecord } from '@repo/utils';
import { APIError } from 'better-auth/api';
import { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it } from 'vitest';
import { AuthRepository } from '../auth.repo';
import { assertStrictSsoSession } from '../identity-guards';

const ORGANIZATION_ID = 'org-1';
const OWNER_ID = 'user-1';

type ProviderRow = Record<string, string | boolean | Date | null>;
type Where = Record<string, unknown>;
type Answer = 'passes' | 'refuses';

const providerRow = (overrides: ProviderRow): ProviderRow => ({
  providerId: 'org-acme',
  organizationId: ORGANIZATION_ID,
  domain: 'example.com',
  exactDomain: false,
  strict: true,
  required: true,
  enabled: true,
  domainVerifiedAt: new Date(),
  breakGlassUserId: 'user-9',
  sessionsValidFrom: new Date(0),
  ...overrides,
});

const matches = (row: ProviderRow, where: Where): boolean =>
  Object.entries(where).every(([column, expected]) =>
    isRecord(expected) ? row[column] !== expected.not : row[column] === expected,
  );

function clientWith(row: ProviderRow): PrismaClient {
  const prisma = new PrismaClient(
    createPrismaClientOptions({ connectionString: 'postgresql://test:test@127.0.0.1:5432/test' }),
  );
  Object.defineProperty(prisma, 'ssoProvider', {
    value: {
      findMany: async ({ where }: { where: Where }) => (matches(row, where) ? [row] : []),
      findFirst: async ({ where }: { where: Where }) => (matches(row, where) ? row : null),
    },
  });
  Object.defineProperty(prisma, 'user', { value: { findUnique: async () => ({ id: OWNER_ID }) } });
  Object.defineProperty(prisma, 'member', {
    value: { findMany: async () => [{ organizationId: ORGANIZATION_ID, assignedRole: { rolePermissions: [] } }] },
  });
  return prisma;
}

async function passwordGateAnswer(prisma: PrismaClient): Promise<Answer> {
  try {
    await rejectSsoRequiredPasswordAuth(prisma, { email: 'owner@example.com' }, () => true);
    return 'passes';
  } catch (error) {
    if (error instanceof APIError && error.status === 'FORBIDDEN') return 'refuses';
    throw error;
  }
}

async function sessionGateAnswer(prisma: PrismaClient): Promise<Answer> {
  const gate = await new AuthRepository(prisma).findStrictSsoGate(ORGANIZATION_ID);
  try {
    assertStrictSsoSession(gate, { userId: OWNER_ID, sessionProviderId: null, sessionCreatedAt: new Date() });
    return 'passes';
  } catch (error) {
    if (error instanceof HttpException && error.getStatus() === HttpStatus.FORBIDDEN) return 'refuses';
    throw error;
  }
}

describe('the password gate and the session gate on the same provider row', () => {
  const rows: { name: string; row: ProviderRow; password: Answer; session: Answer }[] = [
    { name: 'a strict, required, enabled and verified provider', row: {}, password: 'refuses', session: 'refuses' },
    {
      name: 'a strict provider that names the user as its break-glass account',
      row: { breakGlassUserId: OWNER_ID },
      password: 'passes',
      session: 'passes',
    },
    { name: 'a strict provider that is not enabled', row: { enabled: false }, password: 'passes', session: 'passes' },
    {
      name: 'a strict provider with no verified domain',
      row: { domainVerifiedAt: null },
      password: 'passes',
      session: 'passes',
    },
    { name: 'a required provider that is not strict', row: { strict: false }, password: 'passes', session: 'passes' },
    {
      name: 'a provider that is neither strict nor required',
      row: { strict: false, required: false },
      password: 'passes',
      session: 'passes',
    },
    {
      name: 'a strict provider that is not required, the one row on which the gates differ on purpose',
      row: { required: false },
      password: 'passes',
      session: 'refuses',
    },
  ];

  it.each(rows)('$name: the password gate $password, the session gate $session', async (expected) => {
    const prisma = clientWith(providerRow(expected.row));

    expect({ password: await passwordGateAnswer(prisma), session: await sessionGateAnswer(prisma) }).toEqual({
      password: expected.password,
      session: expected.session,
    });
  });
});
