SET LOCAL lock_timeout = '5s';

LOCK TABLE "Gateway" IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  v_fks text;
BEGIN
  SELECT string_agg(format('%s.%s', conrelid::regclass, conname), ', ' ORDER BY conname)
    INTO v_fks
    FROM pg_constraint
   WHERE contype = 'f'
     AND confrelid = '"Gateway"'::regclass;
  IF v_fks IS NOT NULL THEN
    RAISE EXCEPTION 'gateway dedup aborted: re-point these foreign keys into "Gateway" first: %', v_fks;
  END IF;
END
$$;

-- NULL marks an operator row (netplan reads it as 0) and survives the fold; otherwise the numerically lower wins.
UPDATE "Gateway" AS g
SET "routingPriority" = d.priority,
    "updatedAt" = CURRENT_TIMESTAMP
FROM (
  SELECT id,
         first_value(id) OVER (PARTITION BY "prefixId", "gatewayIpId", "vrfId" ORDER BY "createdAt", id) AS keeper_id,
         CASE
           WHEN bool_or("routingPriority" IS NULL) OVER (PARTITION BY "prefixId", "gatewayIpId", "vrfId") THEN NULL
           ELSE min("routingPriority") OVER (PARTITION BY "prefixId", "gatewayIpId", "vrfId")
         END AS priority
  FROM "Gateway"
) AS d
WHERE g.id = d.id
  AND d.id = d.keeper_id
  AND g."routingPriority" IS DISTINCT FROM d.priority;

DELETE FROM "Gateway" AS g
USING (
  SELECT id,
         first_value(id) OVER (PARTITION BY "prefixId", "gatewayIpId", "vrfId" ORDER BY "createdAt", id) AS keeper_id
  FROM "Gateway"
) AS d
WHERE g.id = d.id
  AND d.id <> d.keeper_id;

CREATE UNIQUE INDEX IF NOT EXISTS "Gateway_prefixId_gatewayIpId_vrfId_key"
  ON "Gateway" ("prefixId", "gatewayIpId", COALESCE("vrfId", '00000000-0000-0000-0000-000000000000'::text));
