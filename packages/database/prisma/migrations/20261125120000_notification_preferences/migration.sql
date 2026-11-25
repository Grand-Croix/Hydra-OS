-- classification: internal (per-user notification delivery preferences: userId-scoped in-app and email switches; Notification.visible inbox flag; Notification.emailSentAt delivery timestamp)
-- Rollback: additive, so a code-only revert is schema-safe (older images ignore the columns and table); dropping them takes a new forward migration and loses users' saved opt-outs and the record of which emails went out, so a retried publish could send one again.
-- SET LOCAL scopes the timeout to this migration's transaction.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "visible" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" TEXT NOT NULL,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
