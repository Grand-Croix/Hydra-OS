-- The Netris server cluster a core Cluster maps to, by Netris id. Netris names are labels: a cluster created by
-- legacy Brokkr may carry any name, so lookups go by this id first and by `name = cluster_id` only when no row exists.
CREATE TABLE plugin_netris.server_cluster (
  cluster_id               TEXT PRIMARY KEY,
  netris_server_cluster_id INTEGER NOT NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
