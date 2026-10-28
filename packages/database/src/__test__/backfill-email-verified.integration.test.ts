import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20260923120000_backfill_email_verified/migration.sql', import.meta.url),
  'utf8',
);

function pendingOtpIdentifier(email: string): string {
  return `email-verification-otp-${email.toLowerCase()}`;
}

describe.skipIf(!connectionString)('backfill email-verified migration (shipped SQL)', () => {
  let prisma: PrismaClient;
  const createdUserIds: string[] = [];
  const createdVerificationIds: string[] = [];

  const newUser = async (email: string) => {
    const user = await prisma.user.create({ data: { email, emailVerified: false } });
    createdUserIds.push(user.id);
    return user;
  };

  const newPendingCode = async (email: string) => {
    const verification = await prisma.verification.create({
      data: {
        identifier: pendingOtpIdentifier(email),
        value: 'stored-otp:0',
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });
    createdVerificationIds.push(verification.id);
  };

  const emailVerifiedFor = async (id: string): Promise<boolean> => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { emailVerified: true } });
    return user.emailVerified;
  };

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    if (createdVerificationIds.length > 0) {
      await prisma.verification.deleteMany({ where: { id: { in: createdVerificationIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it('verifies a grandfathered account with no pending code', async () => {
    const user = await newUser(`backfill-plain-${Date.now()}@example.com`);

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(await emailVerifiedFor(user.id)).toBe(true);
  });

  it('leaves an account mid-verification untouched (pending OTP identifier is the real lowercased format)', async () => {
    const user = await newUser(`Backfill-Pending-${Date.now()}@Example.com`);
    await newPendingCode(user.email);

    await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(await emailVerifiedFor(user.id)).toBe(false);
  });

  it('is idempotent: a second run touches no rows', async () => {
    await newUser(`backfill-idempotent-${Date.now()}@example.com`);

    await prisma.$executeRawUnsafe(MIGRATION_SQL);
    const secondRun = await prisma.$executeRawUnsafe(MIGRATION_SQL);

    expect(secondRun).toBe(0);
  });
});
