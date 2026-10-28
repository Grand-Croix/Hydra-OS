-- Imported devices carry a role without their extension row; give each one its row so role=X always has an X row.
INSERT INTO "Switch" ("id", "deviceId", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now()
FROM "Device" d LEFT JOIN "Switch" e ON e."deviceId" = d."id"
WHERE d."role" = 'Switch' AND e."deviceId" IS NULL;

INSERT INTO "Router" ("id", "deviceId", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now()
FROM "Device" d LEFT JOIN "Router" e ON e."deviceId" = d."id"
WHERE d."role" = 'Router' AND e."deviceId" IS NULL;

INSERT INTO "Pdu" ("id", "deviceId", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now()
FROM "Device" d LEFT JOIN "Pdu" e ON e."deviceId" = d."id"
WHERE d."role" = 'PDU' AND e."deviceId" IS NULL;

INSERT INTO "Cdu" ("id", "deviceId", "updatedAt")
SELECT gen_random_uuid()::text, d."id", now()
FROM "Device" d LEFT JOIN "Cdu" e ON e."deviceId" = d."id"
WHERE d."role" = 'CDU' AND e."deviceId" IS NULL;

DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad FROM "Device" d
  LEFT JOIN "Switch" s ON s."deviceId" = d."id"
  LEFT JOIN "Router" r ON r."deviceId" = d."id"
  LEFT JOIN "Pdu" p ON p."deviceId" = d."id"
  LEFT JOIN "Cdu" c ON c."deviceId" = d."id"
  WHERE (d."role" = 'Switch' AND s."deviceId" IS NULL)
     OR (d."role" = 'Router' AND r."deviceId" IS NULL)
     OR (d."role" = 'PDU' AND p."deviceId" IS NULL)
     OR (d."role" = 'CDU' AND c."deviceId" IS NULL);
  IF bad > 0 THEN
    RAISE EXCEPTION 'MTI invariant violated: % switch, router, PDU or CDU device(s) missing their extension row', bad;
  END IF;
END $$;
