-- Drop the broader partial index from the squash baseline, then re-create it
-- scoped to ACTIVE, zone-scoped, DHCP-enabled rows with a relay IP.
DROP INDEX "Prefix_zone_dhcpRelayAgentIp_enabled_key";

CREATE UNIQUE INDEX "Prefix_zone_dhcpRelayAgentIp_enabled_key"
  ON "Prefix"("zoneId", "dhcpRelayAgentIp")
  WHERE "deletedAt" IS NULL
    AND "status" = 'ACTIVE'::"PrefixStatus"
    AND "zoneId" IS NOT NULL
    AND "dhcpMode" IS NOT NULL
    AND "dhcpMode" <> 'OFF'::"DhcpMode"
    AND "dhcpRelayAgentIp" IS NOT NULL;

ALTER TABLE "Prefix" ADD CONSTRAINT "Prefix_relay_requires_zone_check"
  CHECK ("dhcpRelayAgentIp" IS NULL OR "zoneId" IS NOT NULL);
