-- AlterTable
ALTER TABLE "Rack" ADD COLUMN     "roleId" TEXT;

-- CreateIndex
CREATE INDEX "Rack_roleId_idx" ON "Rack"("roleId");

-- AddForeignKey
ALTER TABLE "Rack" ADD CONSTRAINT "Rack_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "DcimRackRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: give every legacy enum value in use a catalog row, then link racks by slug.
INSERT INTO "DcimRackRole" ("id", "name", "slug", "updatedAt")
SELECT gen_random_uuid()::text, initcap(lower(r."role"::text)), lower(r."role"::text), now()
FROM (SELECT DISTINCT "role" FROM "Rack" WHERE "role" IS NOT NULL) r
ON CONFLICT ("slug") DO NOTHING;

UPDATE "Rack" r SET "roleId" = rr."id" FROM "DcimRackRole" rr WHERE rr."slug" = lower(r."role"::text);

-- AlterTable
ALTER TABLE "Rack" DROP COLUMN "role";

-- DropEnum
DROP TYPE "RackRole";
