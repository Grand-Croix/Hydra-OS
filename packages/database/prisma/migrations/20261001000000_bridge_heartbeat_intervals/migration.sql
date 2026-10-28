-- Rename in place, not drop/add, so existing rows keep their timestamps; each
-- existing row becomes a zero-length interval.
ALTER TABLE "BridgeHeartbeat" RENAME COLUMN "receivedAt" TO "lastSeenAt";

ALTER TABLE "BridgeHeartbeat" ADD COLUMN "firstSeenAt" TIMESTAMP(3);
UPDATE "BridgeHeartbeat" SET "firstSeenAt" = "lastSeenAt";
ALTER TABLE "BridgeHeartbeat"
  ALTER COLUMN "firstSeenAt" SET NOT NULL,
  ALTER COLUMN "firstSeenAt" SET DEFAULT CURRENT_TIMESTAMP;

ALTER INDEX "BridgeHeartbeat_zoneId_receivedAt_idx" RENAME TO "BridgeHeartbeat_zoneId_lastSeenAt_idx";
ALTER INDEX "BridgeHeartbeat_instanceId_receivedAt_idx" RENAME TO "BridgeHeartbeat_instanceId_lastSeenAt_idx";
ALTER INDEX "BridgeHeartbeat_receivedAt_idx" RENAME TO "BridgeHeartbeat_lastSeenAt_idx";
