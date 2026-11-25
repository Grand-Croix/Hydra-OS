-- CreateEnum
CREATE TYPE "EgressType" AS ENUM ('Public', 'NAT', 'Private');

-- AlterTable
ALTER TABLE "Device" ADD COLUMN "egressType" "EgressType";

-- NAT can't be split into NAT/Private from stored data; null inherits the zone default (NAT)
UPDATE "Device" SET "egressType" = 'Public' WHERE "networkType" = 'Public';

ALTER TABLE "Device" DROP COLUMN "networkType";

-- DropEnum
DROP TYPE "DeviceNetworkType";

-- AlterTable
ALTER TABLE "Zone" ADD COLUMN "defaultEgressType" "EgressType" NOT NULL DEFAULT 'NAT';
