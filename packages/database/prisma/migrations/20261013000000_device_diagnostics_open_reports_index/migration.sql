-- One statement per file so CONCURRENTLY runs outside a transaction, see 20260825000000.
CREATE INDEX CONCURRENTLY "DeviceDiagnostics_deploymentId_completedAt_idx" ON "DeviceDiagnostics"("deploymentId", "completedAt");
