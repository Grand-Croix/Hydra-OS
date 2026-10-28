CREATE TABLE plugin_rediscloud_zone_acl.zone_acl_ledger (
  zone_id          UUID PRIMARY KEY,
  user_id          TEXT,
  role_id          TEXT,
  rule_id          TEXT,
  wrapped_password TEXT,
  wrapped_enc_key  TEXT,
  state            TEXT NOT NULL DEFAULT 'active'
                     CHECK (state IN ('active', 'torn_down')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
