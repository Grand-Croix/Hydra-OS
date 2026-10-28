-- CreateEnum
CREATE TYPE "BridgeAgentTokenStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "BridgeAgentTokenRevocationReason" AS ENUM ('MANUAL', 'ROTATION', 'SUSPECTED_LEAK', 'DECOMMISSIONED');

-- CreateEnum
CREATE TYPE "BridgeAgentTokenAuditEventType" AS ENUM ('ISSUED', 'ROTATED', 'REVOKED', 'USED_AFTER_REVOKE');

-- CreateTable
CREATE TABLE "BridgeAgentToken" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "bridgeId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "displayId" TEXT NOT NULL,
    "status" "BridgeAgentTokenStatus" NOT NULL DEFAULT 'ACTIVE',
    "rotationGeneration" INTEGER NOT NULL DEFAULT 0,
    "bootstrapExpiresAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedReason" "BridgeAgentTokenRevocationReason",
    "revokedNote" TEXT,
    "issuedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BridgeAgentToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BridgeAgentTokenAuditEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tokenId" UUID NOT NULL,
    "event" "BridgeAgentTokenAuditEventType" NOT NULL,
    "actor" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BridgeAgentTokenAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BridgeAgentToken_tokenHash_key" ON "BridgeAgentToken"("tokenHash");

-- CreateIndex
CREATE INDEX "BridgeAgentToken_bridgeId_status_idx" ON "BridgeAgentToken"("bridgeId", "status");

-- CreateIndex
CREATE INDEX "BridgeAgentToken_status_bootstrapExpiresAt_idx" ON "BridgeAgentToken"("status", "bootstrapExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX bridge_agent_token_one_active_per_bridge ON "BridgeAgentToken" ("bridgeId") WHERE "status" = 'ACTIVE';

-- CreateIndex
CREATE INDEX "BridgeAgentTokenAuditEvent_tokenId_createdAt_idx" ON "BridgeAgentTokenAuditEvent"("tokenId", "createdAt");

-- CreateIndex
CREATE INDEX "BridgeAgentTokenAuditEvent_event_createdAt_idx" ON "BridgeAgentTokenAuditEvent"("event", "createdAt");

-- AddForeignKey
ALTER TABLE "BridgeAgentToken" ADD CONSTRAINT "BridgeAgentToken_bridgeId_fkey" FOREIGN KEY ("bridgeId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BridgeAgentTokenAuditEvent" ADD CONSTRAINT "BridgeAgentTokenAuditEvent_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "BridgeAgentToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;
