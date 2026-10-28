-- AlterTable
ALTER TABLE "PlatformSettings" ADD COLUMN "defaultLiveLayerId" TEXT;

-- AlterTable
ALTER TABLE "Server" ADD COLUMN "liveLayerId" TEXT;

-- AlterTable
ALTER TABLE "Zone" ADD COLUMN "liveLayerId" TEXT;

-- CreateIndex
CREATE INDEX "Server_liveLayerId_idx" ON "Server"("liveLayerId");

-- AddForeignKey
ALTER TABLE "PlatformSettings" ADD CONSTRAINT "PlatformSettings_defaultLiveLayerId_fkey" FOREIGN KEY ("defaultLiveLayerId") REFERENCES "Layer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Server" ADD CONSTRAINT "Server_liveLayerId_fkey" FOREIGN KEY ("liveLayerId") REFERENCES "Layer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Zone" ADD CONSTRAINT "Zone_liveLayerId_fkey" FOREIGN KEY ("liveLayerId") REFERENCES "Layer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
