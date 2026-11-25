-- AlterTable
ALTER TABLE "SsoProvider" ADD COLUMN     "defaultRoleId" TEXT,
ADD COLUMN     "exactDomain" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "SsoProvider_defaultRoleId_idx" ON "SsoProvider"("defaultRoleId");

-- AddForeignKey
ALTER TABLE "SsoProvider" ADD CONSTRAINT "SsoProvider_defaultRoleId_fkey" FOREIGN KEY ("defaultRoleId") REFERENCES "OrganizationMemberRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
