CREATE TABLE plugin_netbird_zone_access.external_id_ledger (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id     UUID NOT NULL,
  kind        TEXT NOT NULL,
  external_id TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (zone_id, kind)
);

CREATE TABLE plugin_netbird_zone_access.grants (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id           UUID NOT NULL,
  requested_by      TEXT NOT NULL,
  requested_by_email TEXT,
  group_id          TEXT NOT NULL,
  policy_id         TEXT NOT NULL,
  setup_key_id      TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at        TIMESTAMPTZ NOT NULL,
  revoked_at        TIMESTAMPTZ
);

CREATE INDEX grants_expires_at_idx ON plugin_netbird_zone_access.grants (expires_at);
CREATE INDEX grants_zone_id_idx ON plugin_netbird_zone_access.grants (zone_id);
