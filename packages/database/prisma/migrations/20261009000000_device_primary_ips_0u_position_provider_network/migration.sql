-- AlterTable
ALTER TABLE "CircuitTermination" ADD COLUMN     "providerNetworkId" TEXT;

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "oobIpId" TEXT,
ADD COLUMN     "primaryIp4Id" TEXT,
ADD COLUMN     "primaryIp6Id" TEXT;

-- AlterTable
ALTER TABLE "DeviceRackAssignment" ALTER COLUMN "position" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "CircuitTermination_providerNetworkId_idx" ON "CircuitTermination"("providerNetworkId");

-- CreateIndex
CREATE INDEX "Device_primaryIp4Id_idx" ON "Device"("primaryIp4Id");

-- CreateIndex
CREATE INDEX "Device_primaryIp6Id_idx" ON "Device"("primaryIp6Id");

-- CreateIndex
CREATE INDEX "Device_oobIpId_idx" ON "Device"("oobIpId");

-- One live device per primary/OOB IP (NetBox OneToOne); a soft-deleted device releases its claim.
CREATE UNIQUE INDEX "Device_active_primaryIp4Id_unique" ON "Device"("primaryIp4Id") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Device_active_primaryIp6Id_unique" ON "Device"("primaryIp6Id") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Device_active_oobIpId_unique" ON "Device"("oobIpId") WHERE "deletedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "CircuitTermination" ADD CONSTRAINT "CircuitTermination_providerNetworkId_fkey" FOREIGN KEY ("providerNetworkId") REFERENCES "ProviderNetwork"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_primaryIp4Id_fkey" FOREIGN KEY ("primaryIp4Id") REFERENCES "IpAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_primaryIp6Id_fkey" FOREIGN KEY ("primaryIp6Id") REFERENCES "IpAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_oobIpId_fkey" FOREIGN KEY ("oobIpId") REFERENCES "IpAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: 0U assignments lose any unit before the CHECK below enforces it
UPDATE "DeviceRackAssignment" SET "position" = NULL WHERE "heightU" = 0;

-- AddCheckConstraint: a 0U device never takes a unit (NetBox Device.clean)
ALTER TABLE "DeviceRackAssignment" ADD CONSTRAINT "DeviceRackAssignment_0u_unpositioned" CHECK (("position" IS NULL) OR ("heightU" > 0));

-- AddCheckConstraint: a termination ends on a zone or a provider network, not both
ALTER TABLE "CircuitTermination" ADD CONSTRAINT "CircuitTermination_zone_or_provider_network" CHECK ((num_nonnulls("zoneId", "providerNetworkId") <= 1));
