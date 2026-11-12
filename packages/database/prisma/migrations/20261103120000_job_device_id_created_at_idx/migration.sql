-- One statement per file so CONCURRENTLY runs outside a transaction, see 20260825000000.
CREATE INDEX CONCURRENTLY "Job_deviceId_createdAt_idx" ON "Job"("deviceId", "createdAt");
