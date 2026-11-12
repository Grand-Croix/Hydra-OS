-- generated names are never reused, so a soft-deleted row keeps its internalName reserved:
-- the uniqueness index now spans tombstones.
-- abort with the colliding names listed: a bare CREATE UNIQUE INDEX would not say which rows collide.
DO $$
DECLARE
  report text;
BEGIN
  SELECT string_agg(format('%s: %s', name, ids), '; ' ORDER BY name)
  INTO report
  FROM (
    SELECT lower("internalName") AS name, string_agg(id, ', ' ORDER BY id) AS ids
    FROM "Device"
    WHERE "internalName" IS NOT NULL
    GROUP BY lower("internalName")
    HAVING count(*) > 1
  ) duplicates;

  IF report IS NOT NULL THEN
    RAISE EXCEPTION 'Device internalName unique index aborted: devices share a name, tombstones included: %', report;
  END IF;
END $$;

DROP INDEX IF EXISTS "Device_active_internalName_ci_unique";
CREATE UNIQUE INDEX "Device_internalName_ci_unique" ON "Device" (lower("internalName"));

-- next generated Device.internalName for a zone + prefix: `{prefix}-{nnnn}-{zone uuidSuffix}`.
-- counts every row, soft-deleted included, so a number is never reused. the
-- number is read right after the prefix, so any suffix length works. ILIKE matches the
-- case-insensitive unique index; a non-digit number is skipped, it can never collide.
-- the advisory lock serialises concurrent callers until their transaction ends,
-- so the caller must write the name in the same transaction. a zone without a uuidSuffix yields NULL.
CREATE OR REPLACE FUNCTION next_device_internal_name(zone_id TEXT, prefix TEXT) RETURNS TEXT AS $$
DECLARE
  suffix TEXT;
  next_n INTEGER;
BEGIN
  SELECT "uuidSuffix" INTO suffix FROM "Zone" WHERE id = zone_id;
  IF suffix IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(prefix || '-' || suffix));

  SELECT COALESCE(MAX(substring("internalName" FROM length(prefix) + 2 FOR 4)::INTEGER), 0) + 1
    INTO next_n
    FROM "Device"
   WHERE "internalName" ILIKE prefix || '-____-' || suffix
     AND substring("internalName" FROM length(prefix) + 2 FOR 4) ~ '^[0-9]{4}$';

  IF next_n > 9999 THEN
    RAISE EXCEPTION 'next_device_internal_name: % numbers exhausted in zone %', prefix, zone_id
      USING ERRCODE = '22003';
  END IF;

  RETURN prefix || '-' || lpad(next_n::TEXT, 4, '0') || '-' || suffix;
END;
$$ LANGUAGE plpgsql;
