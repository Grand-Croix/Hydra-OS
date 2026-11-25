-- classification: internal (hardware inventory: module models, slot layout, module serials)
--
-- Device components (NetBox module bays / modules / module types), ported from Thor (brokkr-app
-- 20261029120000_add_device_component) so the ETL can carry them: the producer publishes DeviceComponentModel and
-- DeviceComponent, and the consumer halts on a table BOSS doesn't have. Same tables, enums, keys and CHECK as Thor,
-- so every row Thor accepted lands here unchanged; Interface.deviceComponentId was skipped as an unknown column until now.

-- Interface gets a new column and index; fail fast instead of queueing behind a long transaction.
SET LOCAL lock_timeout = '5s';
-- CreateEnum
CREATE TYPE "DeviceComponentKind" AS ENUM ('NIC', 'TRANSCEIVER', 'BMC', 'POWER_SUPPLY', 'OTHER');

-- CreateEnum
CREATE TYPE "DeviceComponentStatus" AS ENUM ('PLANNED', 'STAGED', 'ACTIVE', 'OFFLINE', 'FAILED', 'DECOMMISSIONING');

-- AlterTable
ALTER TABLE "Interface" ADD COLUMN     "deviceComponentId" TEXT;

-- CreateTable
CREATE TABLE "DeviceComponentModel" (
    "id" TEXT NOT NULL,
    "kind" "DeviceComponentKind" NOT NULL DEFAULT 'OTHER',
    "manufacturerId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "partNumber" TEXT,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceComponentModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceComponent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT,
    "position" TEXT,
    "description" TEXT,
    "deviceId" TEXT NOT NULL,
    "parentId" TEXT,
    "componentModelId" TEXT,
    "status" "DeviceComponentStatus",
    "serial" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceComponent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeviceComponentModel_kind_idx" ON "DeviceComponentModel"("kind");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceComponentModel_manufacturerId_model_key" ON "DeviceComponentModel"("manufacturerId", "model");

-- CreateIndex
CREATE INDEX "DeviceComponent_deviceId_idx" ON "DeviceComponent"("deviceId");

-- CreateIndex
CREATE INDEX "DeviceComponent_parentId_idx" ON "DeviceComponent"("parentId");

-- CreateIndex
CREATE INDEX "DeviceComponent_componentModelId_idx" ON "DeviceComponent"("componentModelId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceComponent_deviceId_name_key" ON "DeviceComponent"("deviceId", "name");

-- CreateIndex
CREATE INDEX "Interface_deviceComponentId_idx" ON "Interface"("deviceComponentId");

-- AddForeignKey
ALTER TABLE "DeviceComponentModel" ADD CONSTRAINT "DeviceComponentModel_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceComponent" ADD CONSTRAINT "DeviceComponent_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceComponent" ADD CONSTRAINT "DeviceComponent_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "DeviceComponent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceComponent" ADD CONSTRAINT "DeviceComponent_componentModelId_fkey" FOREIGN KEY ("componentModelId") REFERENCES "DeviceComponentModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interface" ADD CONSTRAINT "Interface_deviceComponentId_fkey" FOREIGN KEY ("deviceComponentId") REFERENCES "DeviceComponent"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- An empty slot (no model) has no installed component, so it has no status or serial.
ALTER TABLE "DeviceComponent" ADD CONSTRAINT "DeviceComponent_model_required_for_status_serial"
  CHECK ("componentModelId" IS NOT NULL OR ("status" IS NULL AND "serial" IS NULL));
