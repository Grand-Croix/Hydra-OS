-- AlterTable
ALTER TABLE "Rack" ADD COLUMN     "facilityId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Rack_zoneId_facilityId_key" ON "Rack"("zoneId", "facilityId");

