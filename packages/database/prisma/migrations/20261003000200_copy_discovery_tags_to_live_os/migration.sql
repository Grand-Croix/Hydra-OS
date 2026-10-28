-- Copy the discovery-image tags onto the live OS columns; the tag rows stay until the cleanup release.
DO $$
DECLARE
  copied_servers INTEGER;
  copied_jobs INTEGER;
  copied_zones INTEGER;
BEGIN
  WITH tagged AS (
    SELECT ta."objectId" AS device_id,
           CASE WHEN bool_or(lower(t.slug) = 'discovery-light') THEN 'brokkr-live-light' ELSE 'brokkr-live' END AS live_slug
    FROM "TagAssignment" ta
    JOIN "Tag" t ON t.id = ta."tagId"
    WHERE ta."objectType" = 'DEVICE' AND lower(t.slug) IN ('discovery-light', 'discovery-full')
    GROUP BY ta."objectId"
  )
  UPDATE "Server" s SET "liveLayerId" = l.id, "updatedAt" = NOW()
  FROM tagged JOIN "Layer" l ON l.slug = tagged.live_slug
  WHERE s."deviceId" = tagged.device_id AND s."liveLayerId" IS NULL;
  GET DIAGNOSTICS copied_servers = ROW_COUNT;

  WITH tagged AS (
    SELECT ta."objectId" AS device_id,
           CASE WHEN bool_or(lower(t.slug) = 'discovery-light') THEN 'brokkr-live-light' ELSE 'brokkr-live' END AS live_slug
    FROM "TagAssignment" ta
    JOIN "Tag" t ON t.id = ta."tagId"
    WHERE ta."objectType" = 'DEVICE' AND lower(t.slug) IN ('discovery-light', 'discovery-full')
    GROUP BY ta."objectId"
  )
  UPDATE "Job" j SET job = jsonb_set(j.job, '{liveLayerId}', to_jsonb(l.id)), "updatedAt" = NOW()
  FROM tagged JOIN "Layer" l ON l.slug = tagged.live_slug
  WHERE j.id = tagged.device_id
    AND j."jobType" = 'Commission'
    AND j.status IN ('Pending', 'InProgress')
    AND jsonb_typeof(j.job) = 'object'
    AND NOT (j.job ? 'liveLayerId')
    AND NOT EXISTS (SELECT 1 FROM "Server" s WHERE s."deviceId" = tagged.device_id);
  GET DIAGNOSTICS copied_jobs = ROW_COUNT;

  WITH tagged AS (
    SELECT ta."objectId" AS zone_id,
           CASE WHEN bool_or(lower(t.slug) = 'discovery-light') THEN 'brokkr-live-light' ELSE 'brokkr-live' END AS live_slug
    FROM "TagAssignment" ta
    JOIN "Tag" t ON t.id = ta."tagId"
    WHERE ta."objectType" = 'ZONE' AND lower(t.slug) IN ('discovery-light', 'discovery-full')
    GROUP BY ta."objectId"
  )
  UPDATE "Zone" z SET "liveLayerId" = l.id, "updatedAt" = NOW()
  FROM tagged JOIN "Layer" l ON l.slug = tagged.live_slug
  WHERE z.id = tagged.zone_id AND z."liveLayerId" IS NULL;
  GET DIAGNOSTICS copied_zones = ROW_COUNT;

  RAISE NOTICE 'live os tag copy: % servers, % commission jobs, % zones', copied_servers, copied_jobs, copied_zones;
END $$;
