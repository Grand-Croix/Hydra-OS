-- Denormalized bridge reference (plain TEXT, no FK — mirrors DeviceSecretAuditEvent.deviceId)
-- so audit rows stay queryable per bridge after tokens cascade away with a deleted Device.
ALTER TABLE "BridgeAgentTokenAuditEvent" ADD COLUMN "bridgeId" TEXT NOT NULL DEFAULT '';

-- Backfill from surviving parent rows; the feature is unreleased so only dev DBs hold data.
UPDATE "BridgeAgentTokenAuditEvent" e
SET "bridgeId" = t."bridgeId"
FROM "BridgeAgentToken" t
WHERE e."tokenId" = t."id";

ALTER TABLE "BridgeAgentTokenAuditEvent" ALTER COLUMN "bridgeId" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "BridgeAgentTokenAuditEvent_bridgeId_createdAt_idx" ON "BridgeAgentTokenAuditEvent"("bridgeId", "createdAt");
