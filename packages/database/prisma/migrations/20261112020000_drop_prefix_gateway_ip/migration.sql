-- DropForeignKey
ALTER TABLE "Prefix" DROP CONSTRAINT IF EXISTS "Prefix_gatewayIpId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "Prefix_gatewayIpId_idx";

-- AlterTable
ALTER TABLE "Prefix" DROP COLUMN IF EXISTS "gatewayIpId";
