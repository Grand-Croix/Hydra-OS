-- AlterTable
ALTER TABLE "SsoProvider" ADD COLUMN     "lastRoleSyncClaimValue" TEXT,
ADD COLUMN     "lastRoleSyncResolvedRoleId" TEXT,
ADD COLUMN     "lastRoleSyncVerifiedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "SsoProvider_lastRoleSyncResolvedRoleId_idx" ON "SsoProvider"("lastRoleSyncResolvedRoleId");

-- AddForeignKey
ALTER TABLE "SsoProvider" ADD CONSTRAINT "SsoProvider_lastRoleSyncResolvedRoleId_fkey" FOREIGN KEY ("lastRoleSyncResolvedRoleId") REFERENCES "OrganizationMemberRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
