ALTER TABLE "PowerOutlet" ADD COLUMN "powerPortId" TEXT;

ALTER TABLE "PowerOutlet" ADD CONSTRAINT "PowerOutlet_powerPortId_fkey"
  FOREIGN KEY ("powerPortId") REFERENCES "PowerPort"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "PowerOutlet_powerPortId_idx" ON "PowerOutlet"("powerPortId");

-- Readers used to infer the inlet when a device has exactly one; store that mapping instead.
UPDATE "PowerOutlet" o
SET "powerPortId" = inlet."id"
FROM (
  SELECT "deviceId", min("id") AS "id"
  FROM "PowerPort"
  GROUP BY "deviceId"
  HAVING count(*) = 1
) inlet
WHERE inlet."deviceId" = o."deviceId";
