-- CreateEnum
CREATE TYPE "ZoneInfinibandPartitionManager" AS ENUM ('NETRIS', 'BROKKR');

-- AlterTable
ALTER TABLE "Zone" ADD COLUMN "infinibandPartitionManager" "ZoneInfinibandPartitionManager";
