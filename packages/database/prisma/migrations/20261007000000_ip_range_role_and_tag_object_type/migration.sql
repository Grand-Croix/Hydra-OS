-- AlterEnum
ALTER TYPE "TagObjectType" ADD VALUE IF NOT EXISTS 'IP_RANGE';

-- AlterTable
ALTER TABLE "IpRange" ADD COLUMN "roleId" TEXT;

-- CreateIndex
CREATE INDEX "IpRange_roleId_idx" ON "IpRange"("roleId");

-- AddForeignKey
ALTER TABLE "IpRange" ADD CONSTRAINT "IpRange_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "IpamPrefixVlanRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
