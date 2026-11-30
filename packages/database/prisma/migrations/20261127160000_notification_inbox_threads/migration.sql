-- classification: internal (Notification.threadKey groups one server action; Notification.inboxHead is false once a newer row in that thread replaced it)
-- Rollback: additive, so a code-only revert is schema-safe (older images ignore the columns). Dropping them takes a new forward migration. Hidden email-only rows are not deleted by retention. The indexes are built CONCURRENTLY in the two migrations that follow.
-- SET LOCAL scopes the timeout to this migration's transaction.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "threadKey" TEXT,
ADD COLUMN "inboxHead" BOOLEAN NOT NULL DEFAULT true;
