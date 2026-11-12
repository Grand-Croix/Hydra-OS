-- AlterTable
ALTER TABLE "SsoProvider" ADD COLUMN     "rolesClaimName" TEXT;

-- CreateTable
CREATE TABLE "SsoRoleMapping" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "externalValue" TEXT NOT NULL,
    "internalRoleId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SsoRoleMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SsoRoleMapping_internalRoleId_idx" ON "SsoRoleMapping"("internalRoleId");

-- CreateIndex
CREATE UNIQUE INDEX "SsoRoleMapping_providerId_externalValue_key" ON "SsoRoleMapping"("providerId", "externalValue");

-- AddForeignKey
ALTER TABLE "SsoRoleMapping" ADD CONSTRAINT "SsoRoleMapping_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "SsoProvider"("providerId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SsoRoleMapping" ADD CONSTRAINT "SsoRoleMapping_internalRoleId_fkey" FOREIGN KEY ("internalRoleId") REFERENCES "OrganizationMemberRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

