-- The only statement in its file, so Prisma runs it outside a transaction block and the build never blocks cable writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "CableTermination_terminationType_terminationId_idx" ON "CableTermination"("terminationType", "terminationId");
