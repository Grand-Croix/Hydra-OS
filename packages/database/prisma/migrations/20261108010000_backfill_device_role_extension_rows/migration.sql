-- Role-tagged devices whose 1:1 extension row was never created (NetBox-importer era, or any role
-- change/import since) fail the admin records' non-nullable extension parse. Adds the FK-only row
-- every such device should have; all other extension columns are nullable or defaulted
-- (Bridge.isOnline via 20260820230000, Cdu.airflow via its column default). Server is excluded: its
-- row is not FK-only (20261102220000_server_role); NetworkSwitch has no extension table.
-- 20261014010000_backfill_role_extension_rows ran this same backfill for Switch/Router/Pdu/Cdu once,
-- as a point-in-time fix — it does not cover a device that becomes orphaned afterward (role changed,
-- re-imported, etc.), so those four roles are repeated here alongside Bridge/RackBrush/PatchPanel to
-- give every orphan a row regardless of role or when it was orphaned.

INSERT INTO "Bridge" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "Bridge" e ON e."deviceId" = d."id"
WHERE d."role" = 'Bridge' AND e."deviceId" IS NULL;

INSERT INTO "RackBrush" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "RackBrush" e ON e."deviceId" = d."id"
WHERE d."role" = 'RackBrush' AND e."deviceId" IS NULL;

INSERT INTO "PatchPanel" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "PatchPanel" e ON e."deviceId" = d."id"
WHERE d."role" = 'PatchPanel' AND e."deviceId" IS NULL;

INSERT INTO "Switch" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "Switch" e ON e."deviceId" = d."id"
WHERE d."role" = 'Switch' AND e."deviceId" IS NULL;

INSERT INTO "Router" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "Router" e ON e."deviceId" = d."id"
WHERE d."role" = 'Router' AND e."deviceId" IS NULL;

INSERT INTO "Pdu" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "Pdu" e ON e."deviceId" = d."id"
WHERE d."role" = 'PDU' AND e."deviceId" IS NULL;

INSERT INTO "Cdu" ("id", "deviceId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now(), now()
FROM "Device" d LEFT JOIN "Cdu" e ON e."deviceId" = d."id"
WHERE d."role" = 'CDU' AND e."deviceId" IS NULL;

DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad FROM "Device" d
  LEFT JOIN "Bridge" b ON b."deviceId" = d."id"
  LEFT JOIN "RackBrush" rb ON rb."deviceId" = d."id"
  LEFT JOIN "PatchPanel" pp ON pp."deviceId" = d."id"
  LEFT JOIN "Switch" sw ON sw."deviceId" = d."id"
  LEFT JOIN "Router" rt ON rt."deviceId" = d."id"
  LEFT JOIN "Pdu" pd ON pd."deviceId" = d."id"
  LEFT JOIN "Cdu" cd ON cd."deviceId" = d."id"
  WHERE (d."role" = 'Bridge' AND b."deviceId" IS NULL)
     OR (d."role" = 'RackBrush' AND rb."deviceId" IS NULL)
     OR (d."role" = 'PatchPanel' AND pp."deviceId" IS NULL)
     OR (d."role" = 'Switch' AND sw."deviceId" IS NULL)
     OR (d."role" = 'Router' AND rt."deviceId" IS NULL)
     OR (d."role" = 'PDU' AND pd."deviceId" IS NULL)
     OR (d."role" = 'CDU' AND cd."deviceId" IS NULL);
  IF bad > 0 THEN
    RAISE EXCEPTION 'MTI invariant violated: % device(s) missing their role extension row', bad;
  END IF;
END $$;
