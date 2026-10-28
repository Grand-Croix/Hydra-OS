-- DropIndex
DROP INDEX "Prefix_isPool_idx";

-- AlterTable
ALTER TABLE "Prefix" DROP COLUMN "isPool";
