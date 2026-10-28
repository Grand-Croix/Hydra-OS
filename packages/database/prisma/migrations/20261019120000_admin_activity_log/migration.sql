-- CreateEnum
CREATE TYPE "AdminActivityOutcome" AS ENUM ('SUCCEEDED', 'DENIED');

-- CreateTable
CREATE TABLE "AdminActivityLog" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "organizationId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "outcome" "AdminActivityOutcome" NOT NULL,
    "requestId" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "internalDetail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdminActivityLog_createdAt_id_idx" ON "AdminActivityLog"("createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "AdminActivityLog_organizationId_createdAt_id_idx" ON "AdminActivityLog"("organizationId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "AdminActivityLog_actorUserId_createdAt_id_idx" ON "AdminActivityLog"("actorUserId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "AdminActivityLog_action_createdAt_id_idx" ON "AdminActivityLog"("action", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "AdminActivityLog_targetId_createdAt_id_idx" ON "AdminActivityLog"("targetId", "createdAt" DESC, "id" DESC);
