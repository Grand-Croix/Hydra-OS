-- DropIndex
DROP INDEX "IpAddress_assignedObjectType_assignedObjectId_idx";

-- AlterTable
ALTER TABLE "IpAddress" DROP COLUMN "assignedObjectType",
DROP COLUMN "assignedObjectId";

-- DropEnum
DROP TYPE "AssignedObjectType";
