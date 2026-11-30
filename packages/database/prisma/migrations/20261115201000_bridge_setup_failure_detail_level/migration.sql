-- Rollback: a code-only revert is schema-safe (older images ignore the column); dropping it takes a new forward migration (DROP COLUMN, then DROP TYPE) and loses admin-set levels.
-- SET LOCAL scopes the timeout to this migration's transaction.
SET LOCAL lock_timeout = '5s';

-- CreateEnum: how much a bridge agent collects when a setup job fails
CREATE TYPE "BridgeSetupFailureDetailLevel" AS ENUM ('summary', 'stderr', 'journal');

-- AlterTable: existing bridges keep the protocol default (command output)
ALTER TABLE "Bridge" ADD COLUMN "setupFailureDetailLevel" "BridgeSetupFailureDetailLevel" NOT NULL DEFAULT 'stderr';
