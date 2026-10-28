-- AlterTable
ALTER TABLE "Vrf" ADD COLUMN "zoneId" TEXT;

-- CreateIndex
CREATE INDEX "Vrf_organizationId_zoneId_idx" ON "Vrf"("organizationId", "zoneId");

-- CreateIndex
CREATE UNIQUE INDEX "Vrf_active_unique_org_zone" ON "Vrf"("organizationId", "zoneId") WHERE "deletedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "Vrf" ADD CONSTRAINT "Vrf_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE SET NULL ON UPDATE CASCADE;
