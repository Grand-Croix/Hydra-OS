-- The Netris site a core Zone maps to, by Netris id. Netris names are labels: a site may carry any name, so lookups
-- go by this id first and by `name = S-<uuidSuffix>` only when no row exists.
CREATE TABLE plugin_netris.zone_site (
  zone_id        TEXT PRIMARY KEY,
  netris_site_id INTEGER NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
