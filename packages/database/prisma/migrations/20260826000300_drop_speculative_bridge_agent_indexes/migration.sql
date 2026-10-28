-- Both indexes were added ahead of any query consumer: bootstrap expiry is enforced by the
-- Redis TTL (no DB sweep exists), and no cross-bridge event query exists yet. Re-add with the consumer.
DROP INDEX "BridgeAgentToken_status_bootstrapExpiresAt_idx";

-- DropIndex
DROP INDEX "BridgeAgentTokenAuditEvent_event_createdAt_idx";
