-- AlterTable
ALTER TABLE "ZoneBridgeSetup" ADD COLUMN     "legacyZoneSlash" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3),
ALTER COLUMN "secretIdEncrypted" DROP NOT NULL,
ALTER COLUMN "userPasswordEncrypted" DROP NOT NULL,
ALTER COLUMN "ipmiPasswordEncrypted" DROP NOT NULL,
ALTER COLUMN "sshPrivateKeyEncrypted" DROP NOT NULL;

-- All-or-nothing revocation: live = all four secrets and no revokedAt; revoked = revokedAt and no secrets. Null-secret-with-null-revokedAt is corruption, not a state.
-- Hand-written: Prisma cannot model CHECK constraints — this migration is the source of truth.
ALTER TABLE "ZoneBridgeSetup" ADD CONSTRAINT "ZoneBridgeSetup_secrets_revocation_check" CHECK (
  ("revokedAt" IS NULL
    AND "secretIdEncrypted" IS NOT NULL AND "userPasswordEncrypted" IS NOT NULL
    AND "ipmiPasswordEncrypted" IS NOT NULL AND "sshPrivateKeyEncrypted" IS NOT NULL)
  OR
  ("revokedAt" IS NOT NULL
    AND "secretIdEncrypted" IS NULL AND "userPasswordEncrypted" IS NULL
    AND "ipmiPasswordEncrypted" IS NULL AND "sshPrivateKeyEncrypted" IS NULL)
);
