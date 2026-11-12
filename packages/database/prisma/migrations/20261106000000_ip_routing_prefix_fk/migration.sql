-- AlterTable
ALTER TABLE "IpAddress" ADD COLUMN "routingPrefixId" TEXT;

-- resolve each stored destination to the live prefix with the same CIDR in the IP's organization, preferring the
-- IP's VRF; a destination with no such prefix is left unset rather than guessed across organizations
UPDATE "IpAddress" ip
SET "routingPrefixId" = (
  SELECT p.id
  FROM "Prefix" p
  WHERE p.prefix = ip."routingPrefix"
    AND p."organizationId" = ip."organizationId"
    AND p."deletedAt" IS NULL
  ORDER BY (p."vrfId" IS NOT DISTINCT FROM ip."vrfId") DESC, p."createdAt", p.id
  LIMIT 1
)
WHERE ip."routingPrefix" IS NOT NULL;

-- AlterTable
ALTER TABLE "IpAddress" DROP COLUMN "routingPrefix";

-- CreateIndex
CREATE INDEX "IpAddress_routingPrefixId_idx" ON "IpAddress"("routingPrefixId");

-- AddForeignKey
ALTER TABLE "IpAddress" ADD CONSTRAINT "IpAddress_routingPrefixId_fkey" FOREIGN KEY ("routingPrefixId") REFERENCES "Prefix"("id") ON DELETE SET NULL ON UPDATE CASCADE;
