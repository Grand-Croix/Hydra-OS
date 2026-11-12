-- AlterTable
ALTER TABLE "DeviceToken" ADD COLUMN "jobId" TEXT;

-- CreateIndex
CREATE INDEX "DeviceToken_jobId_idx" ON "DeviceToken"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX device_token_one_pending_per_context ON "DeviceToken" ("deviceId", "context") WHERE "status" = 'PENDING';
