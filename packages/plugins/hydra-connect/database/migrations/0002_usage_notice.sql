-- When an operator dismissed the usage-data notice for every operator. Not on instance: that row is deleted on re-registration.
CREATE TABLE plugin_hydra_connect.usage_notice (
  id           INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  dismissed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
