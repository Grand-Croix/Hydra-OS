-- The only statement in its file, so Prisma runs it outside a transaction block; lookups use the index built just before.
DROP INDEX CONCURRENTLY IF EXISTS "CableTermination_terminationType_terminationId_key";
