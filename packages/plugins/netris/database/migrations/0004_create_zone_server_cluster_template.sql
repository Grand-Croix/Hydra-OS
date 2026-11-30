-- The Netris server cluster template a core Zone uses per east/west network type, by Netris id. Netris names are
-- labels: lookups go by this id first and by `name = <network_type>-<uuidSuffix>` only when no row exists.
CREATE TABLE plugin_netris.zone_server_cluster_template (
  zone_id            TEXT NOT NULL,
  network_type       TEXT NOT NULL,
  netris_template_id INTEGER NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (zone_id, network_type)
);
