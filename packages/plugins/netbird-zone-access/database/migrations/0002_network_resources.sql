CREATE TABLE plugin_netbird_zone_access.network_resources (
  zone_id     UUID NOT NULL,
  address     TEXT NOT NULL,
  external_id TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (zone_id, address)
);

INSERT INTO plugin_netbird_zone_access.network_resources (zone_id, address, external_id)
SELECT
  l.zone_id,
  split_part(pair, '=', 1),
  substr(pair, length(split_part(pair, '=', 1)) + 2)
FROM plugin_netbird_zone_access.external_id_ledger l
CROSS JOIN LATERAL unnest(string_to_array(l.external_id, ',')) AS pair
WHERE l.kind = 'networkResource' AND pair LIKE '%=%'
ON CONFLICT (zone_id, address) DO NOTHING;

DO $$
DECLARE
  legacy_pair_count integer;
  malformed_pair_count integer;
  missing_count integer;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE pair NOT LIKE '%=%')
    INTO legacy_pair_count, malformed_pair_count
  FROM plugin_netbird_zone_access.external_id_ledger l
  CROSS JOIN LATERAL unnest(string_to_array(l.external_id, ',')) AS pair
  WHERE l.kind = 'networkResource';

  SELECT count(*) INTO missing_count
  FROM plugin_netbird_zone_access.external_id_ledger l
  CROSS JOIN LATERAL unnest(string_to_array(l.external_id, ',')) AS pair
  WHERE l.kind = 'networkResource'
    AND pair LIKE '%=%'
    AND NOT EXISTS (
      SELECT 1
      FROM plugin_netbird_zone_access.network_resources r
      WHERE r.zone_id = l.zone_id AND r.address = split_part(pair, '=', 1)
    );

  IF missing_count > 0 THEN
    RAISE EXCEPTION 'netbird-zone-access 0002_network_resources: % well-formed legacy networkResource pair(s) failed to unpack into network_resources; rolling back', missing_count;
  END IF;

  IF malformed_pair_count > 0 THEN
    RAISE WARNING 'netbird-zone-access 0002_network_resources: dropping % legacy networkResource pair(s) without an = delimiter', malformed_pair_count;
  END IF;

  RAISE NOTICE 'netbird-zone-access 0002_network_resources: unpacked % legacy networkResource pair(s) (% malformed skipped)', legacy_pair_count - malformed_pair_count, malformed_pair_count;
END $$;

DELETE FROM plugin_netbird_zone_access.external_id_ledger WHERE kind = 'networkResource';
