-- Retire the legacy DeviceRole values.
-- Mirrors brokkr-app's 20260829150000 (prod census there: the only legacy
-- rows were 34 Baremetal, all already carrying Server extensions). The
-- Server->DiscoveredHost re-onboarding trigger exception is dropped too —
-- the re-onboard flow was removed and DiscoveredHost no longer exists.

-- MTI safety net: give any legacy host-role device missing its Server row
-- one before the remap, so role=Server never exists without its extension.
INSERT INTO "Server" ("id", "deviceId", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now()
FROM "Device" d
LEFT JOIN "Server" s ON s."deviceId" = d."id"
WHERE d."role"::text IN ('Hypervisor','Baremetal','Cluster','VM','Decommissioned','DiscoveredHost','OffMarketplaceHost')
  AND s."deviceId" IS NULL;

-- role is write-once (device_role_write_once trigger); this remap is the
-- sanctioned bulk correction, so bypass the trigger for exactly this step.
ALTER TABLE "Device" DISABLE TRIGGER device_role_write_once;
UPDATE "Device" SET "role" = 'Server'
WHERE "role"::text IN ('Hypervisor','Baremetal','Cluster','VM','Decommissioned','DiscoveredHost','OffMarketplaceHost');
ALTER TABLE "Device" ENABLE TRIGGER device_role_write_once;

-- Post-conditions: abort rather than commit a broken MTI state if the remap
-- missed a row — e.g. the INSERT/UPDATE role tuples drifting apart, or rows
-- minted between the census and this deploy.
DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad FROM "Device"
  WHERE "role"::text IN ('Hypervisor','Baremetal','Cluster','VM','Decommissioned','DiscoveredHost','OffMarketplaceHost');
  IF bad > 0 THEN
    RAISE EXCEPTION 'legacy role remap incomplete: % Device row(s) still carry a legacy role', bad;
  END IF;

  SELECT count(*) INTO bad FROM "Device" d
  LEFT JOIN "Server" s ON s."deviceId" = d."id"
  WHERE d."role" = 'Server' AND s."deviceId" IS NULL;
  IF bad > 0 THEN
    RAISE EXCEPTION 'MTI invariant violated: % role=Server device(s) missing a Server row', bad;
  END IF;
END $$;

-- Rebuild DeviceRole without the legacy labels.
CREATE TYPE "DeviceRole_new" AS ENUM ('NetworkSwitch', 'Server', 'Bridge', 'Switch', 'Router', 'PDU', 'CDU', 'RackBrush', 'PatchPanel');
ALTER TABLE "Device" ALTER COLUMN "role" TYPE "DeviceRole_new" USING ("role"::text::"DeviceRole_new");
ALTER TYPE "DeviceRole" RENAME TO "DeviceRole_old";
ALTER TYPE "DeviceRole_new" RENAME TO "DeviceRole";
DROP TYPE "DeviceRole_old";

-- Write-once trigger, minus the retired Server->DiscoveredHost exception
-- (converges with brokkr-app's trigger).
CREATE OR REPLACE FUNCTION public.block_device_role_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.role IS NOT NULL
     AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION
      'Device.role is write-once: cannot change role of device % from % to % (a role may only be assigned while unassigned). Disable trigger device_role_write_once to override manually.',
      OLD.id, OLD.role, NEW.role
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$
;
