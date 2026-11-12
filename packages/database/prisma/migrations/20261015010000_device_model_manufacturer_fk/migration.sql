-- AlterTable
ALTER TABLE "DeviceModel" ADD COLUMN "manufacturerId" TEXT;

-- Backfill: give every manufacturer string a catalog row (matched case-insensitively), then link models.
INSERT INTO "Manufacturer" ("id", "name", "updatedAt")
SELECT gen_random_uuid()::text, n."name", now()
FROM (
  SELECT DISTINCT ON (lower(trim(dm."manufacturer"))) trim(dm."manufacturer") AS "name"
  FROM "DeviceModel" dm
  ORDER BY lower(trim(dm."manufacturer")), trim(dm."manufacturer")
) n
WHERE NOT EXISTS (SELECT 1 FROM "Manufacturer" m WHERE lower(m."name") = lower(n."name"));

UPDATE "DeviceModel" dm SET "manufacturerId" = m."id"
FROM "Manufacturer" m
WHERE lower(m."name") = lower(trim(dm."manufacturer"));

DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad FROM "DeviceModel" WHERE "manufacturerId" IS NULL;
  IF bad > 0 THEN
    RAISE EXCEPTION '% device model(s) could not be linked to a manufacturer', bad;
  END IF;
END $$;

ALTER TABLE "DeviceModel" ALTER COLUMN "manufacturerId" SET NOT NULL;

-- DropIndex
DROP INDEX "DeviceModel_manufacturer_model_key";

-- AlterTable
ALTER TABLE "DeviceModel" DROP COLUMN "manufacturer";

-- The old key was case-sensitive, so "Dell"/"DELL" rows with the same model now collide.
DO $$
DECLARE dup integer;
BEGIN
  SELECT count(*) INTO dup FROM (
    SELECT 1 FROM "DeviceModel" GROUP BY "manufacturerId", "model" HAVING count(*) > 1
  ) c;
  IF dup > 0 THEN
    RAISE EXCEPTION '% (manufacturerId, model) pair(s) collide after linking manufacturers case-insensitively; merge or rename them (SELECT "manufacturerId", "model", count(*) FROM "DeviceModel" GROUP BY 1, 2 HAVING count(*) > 1) and re-run', dup;
  END IF;
END $$;

-- CreateIndex
CREATE UNIQUE INDEX "DeviceModel_manufacturerId_model_key" ON "DeviceModel"("manufacturerId", "model");

-- AddForeignKey
ALTER TABLE "DeviceModel" ADD CONSTRAINT "DeviceModel_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Device_deviceModelId_idx" ON "Device"("deviceModelId");
