-- DropIndex
DROP INDEX "DeviceTestRun_deviceMetadataId_idx";

-- AlterTable
ALTER TABLE "DeviceTestRun" DROP COLUMN "deviceMetadataId";
