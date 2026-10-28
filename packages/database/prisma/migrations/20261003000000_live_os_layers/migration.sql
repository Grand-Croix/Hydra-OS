-- live OS layers: the layer-forge manifest owns the liveOS group and these rows; this fills only what a hub without a manifest seed lacks.
DO $$
DECLARE
  live_group_id TEXT;
BEGIN
  INSERT INTO "LayerGroup" (id, slug, name, "selectionType", "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, 'liveOS', 'Live OS Image', 'MULTI_SELECT', NOW(), NOW())
  ON CONFLICT (slug) DO NOTHING;

  SELECT id INTO live_group_id FROM "LayerGroup" WHERE slug = 'liveOS';

  INSERT INTO "Layer" (id, slug, name, family, kind, "layerGroupId", "createdAt", "updatedAt")
  VALUES
    (gen_random_uuid()::text, 'brokkr-live', 'Brokkr Live OS Bundle', 'image', 'LIVE', live_group_id, NOW(), NOW()),
    (gen_random_uuid()::text, 'brokkr-live-light', 'Brokkr Live OS Bundle (Light)', 'image', 'LIVE', live_group_id, NOW(), NOW())
  ON CONFLICT (slug) DO NOTHING;

  UPDATE "Layer" SET kind = 'LIVE', "updatedAt" = NOW()
  WHERE slug IN ('brokkr-live', 'brokkr-live-light') AND kind <> 'LIVE';

  UPDATE "Deployment" SET "rescueLayerId" = (SELECT id FROM "Layer" WHERE slug = 'brokkr-live'), "updatedAt" = NOW()
  WHERE "rescueLayerId" = (SELECT id FROM "Layer" WHERE slug = 'ubuntu-rescue-os');
END $$;
