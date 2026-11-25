CREATE TABLE plugin_netbird_zone_access.bridge_setup_keys (
  seq         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zone_id     UUID NOT NULL,
  bridge_id   UUID NOT NULL,
  external_id TEXT NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX bridge_setup_keys_bridge_idx ON plugin_netbird_zone_access.bridge_setup_keys (zone_id, bridge_id, seq);
