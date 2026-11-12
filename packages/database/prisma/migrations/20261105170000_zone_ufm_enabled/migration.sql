-- Rollback: a code-only revert is schema-safe (older images ignore the column); dropping it takes a new forward migration and loses admin-set values.
-- SET LOCAL scopes the timeout to this migration's transaction.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Zone" ADD COLUMN "ufmEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Seed from the global `ufm` tag on live bridges. It runs in the column's own transaction, so no later value exists to overwrite.
-- Only role=Bridge counts, and only the global tag: slugs are unique per organization.
UPDATE "Zone" z
   SET "ufmEnabled" = true
 WHERE z."ufmEnabled" = false
   AND z."deletedAt" IS NULL
   AND EXISTS (
     SELECT 1
       FROM "Device" d
       JOIN "TagAssignment" ta ON ta."objectType" = 'DEVICE' AND ta."objectId" = d."id"
       JOIN "Tag" t ON t."id" = ta."tagId"
      WHERE d."zoneId" = z."id"
        AND d."role" = 'Bridge'
        AND d."deletedAt" IS NULL
        AND t."slug" = 'ufm'
        AND t."organizationId" IS NULL
   );
