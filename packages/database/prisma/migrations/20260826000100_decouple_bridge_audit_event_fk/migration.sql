-- Drop the CASCADE FK from BridgeAgentTokenAuditEvent → BridgeAgentToken so audit
-- rows survive token and bridge deletion. tokenId becomes a plain UUID reference,
-- mirroring DeviceSecretAuditEvent. The existing indexes are retained.
ALTER TABLE "BridgeAgentTokenAuditEvent" DROP CONSTRAINT "BridgeAgentTokenAuditEvent_tokenId_fkey";
