import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261006120000_null_account_oauth_tokens/migration.sql', import.meta.url),
  'utf8',
);

const TOKENS = { accessToken: 'entra-access', refreshToken: 'entra-refresh', idToken: 'entra.id.jwt' };

describe.skipIf(!connectionString)('null account OAuth tokens migration (shipped SQL)', () => {
  let prisma: PrismaClient;
  const createdUserIds: string[] = [];

  const newAccount = async (data: {
    providerId: string;
    accessToken?: string | null;
    refreshToken?: string | null;
    idToken?: string | null;
    password?: string | null;
  }) => {
    const user = await prisma.user.create({
      data: { email: `oauth-null-${data.providerId}-${Date.now()}-${createdUserIds.length}@example.com` },
    });
    createdUserIds.push(user.id);
    return prisma.account.create({ data: { userId: user.id, ...data } });
  };

  const tokensOf = (id: string) =>
    prisma.account.findUniqueOrThrow({
      where: { id },
      select: { accessToken: true, refreshToken: true, idToken: true, password: true },
    });

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it('nulls all three tokens on an SSO account', async () => {
    const account = await newAccount({ providerId: 'microsoft', ...TOKENS });

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(await tokensOf(account.id)).toEqual({
      accessToken: null,
      refreshToken: null,
      idToken: null,
      password: null,
    });
  });

  it('leaves a credential account, including its password hash, untouched', async () => {
    const account = await newAccount({ providerId: 'credential', password: 'bcrypt-hash', ...TOKENS });

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(await tokensOf(account.id)).toEqual({ ...TOKENS, password: 'bcrypt-hash' });
  });

  it('nulls a partially populated SSO account (idToken only)', async () => {
    const account = await newAccount({ providerId: 'microsoft', idToken: 'entra.id.jwt' });

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect((await tokensOf(account.id)).idToken).toBeNull();
  });

  it('is idempotent: a second run touches no rows', async () => {
    await newAccount({ providerId: 'microsoft', ...TOKENS });

    await prisma.$executeRawUnsafe(MIGRATION_SQL);
    const secondRun = await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(secondRun).toBe(0);
  });
});
