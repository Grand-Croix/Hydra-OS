-- The registration Hydra Connect issued: instance_id is the install id every event carries.
-- Usage events are sent as the bus delivers them and never stored here. Nothing here reads a core table.
CREATE TABLE plugin_hydra_connect.instance (
  id                    INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  instance_id           TEXT NOT NULL,
  api_key               TEXT NOT NULL,
  registered_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_notice_at      TIMESTAMPTZ,
  update_notice_url     TEXT,
  update_notice_version TEXT,
  last_heartbeat_at     TIMESTAMPTZ,
  last_event_sent_at    TIMESTAMPTZ
);
