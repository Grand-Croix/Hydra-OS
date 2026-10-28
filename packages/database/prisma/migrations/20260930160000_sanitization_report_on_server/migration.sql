-- A sanitization report records a disk wipe, and only Servers are wiped, so reports hang off
-- "Server" rather than the umbrella "Device". Converges with brokkr-app's sanitization_reports.
-- Pre-deploy check (with_server must equal reports, or this migration aborts):
--   SELECT count(*) AS reports, count(s.id) AS with_server
--   FROM "sanitization_reports" r LEFT JOIN "Server" s ON s."deviceId" = r."deviceId";

ALTER TABLE "sanitization_reports" ADD COLUMN "serverId" TEXT;

UPDATE "sanitization_reports" r
SET "serverId" = s.id
FROM "Server" s
WHERE s."deviceId" = r."deviceId";

-- Reports are NIST 800-88 audit records: never drop an orphan. Abort so the operator can create
-- the device's missing Server row and re-run.
DO $$
DECLARE
  orphan_count bigint;
  orphan_devices text;
BEGIN
  SELECT count(*), string_agg(DISTINCT "deviceId", ', ')
  INTO orphan_count, orphan_devices
  FROM "sanitization_reports"
  WHERE "serverId" IS NULL;

  IF orphan_count > 0 THEN
    RAISE EXCEPTION
      'sanitization_reports -> Server aborted: % report(s) belong to devices with no Server row: %',
      orphan_count, orphan_devices;
  END IF;
END $$;

ALTER TABLE "sanitization_reports" ALTER COLUMN "serverId" SET NOT NULL;

ALTER TABLE "sanitization_reports" DROP CONSTRAINT "sanitization_reports_deviceId_fkey";
DROP INDEX "sanitization_reports_deviceId_jobId_key";

ALTER TABLE "sanitization_reports" ADD CONSTRAINT "sanitization_reports_serverId_fkey"
  FOREIGN KEY ("serverId") REFERENCES "Server"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "sanitization_reports_serverId_jobId_key" ON "sanitization_reports"("serverId", "jobId");

ALTER TABLE "sanitization_reports" DROP COLUMN "deviceId";
