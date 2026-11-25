-- AlterTable
ALTER TABLE "SsoProvider" ADD COLUMN     "breakGlassUserId" TEXT,
ADD COLUMN     "demoteOnMissingClaim" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "strict" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "SsoProvider_breakGlassUserId_idx" ON "SsoProvider"("breakGlassUserId");
