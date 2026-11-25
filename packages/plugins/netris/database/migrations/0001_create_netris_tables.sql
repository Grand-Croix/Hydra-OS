-- Netris plugin state. The `plugin_netris` schema itself is created by the
-- plugin migrator before this runs. No cross-schema foreign keys to core:
-- core rows (organization, deployment, cluster, IPAM) are referenced by bare
-- id/uuid strings, matching the operator-hub pattern.

-- The customer's Netris VPC + the IPAM/core objects it owns. One per (org, zone)
-- east/west cluster. Links back to the vendor-neutral core Cluster by id.
CREATE TABLE plugin_netris.vpc (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Core Cluster.id this VPC realizes (vendor-neutral). Unique: one Netris VPC
  -- per core cluster.
  cluster_id            TEXT NOT NULL UNIQUE,
  organization_id       TEXT NOT NULL,
  -- Netris controller object ids.
  netris_tenant_id      INTEGER NOT NULL,
  netris_vpc_id         INTEGER NOT NULL,
  netris_vnet_id        INTEGER NOT NULL,
  -- Core IPAM object ids this VPC created (uuids into core Vrf/Prefix/Gateway).
  vrf_id                TEXT,
  allocation_prefix_id  TEXT,
  subnet_prefix_id      TEXT,
  gateway_id            TEXT,
  gateway_ip_id         TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX vpc_organization_id_idx ON plugin_netris.vpc (organization_id);

-- Per-deployment Netris state that is NOT vendor-neutral (so it lives here, not
-- on the core Deployment). The public/private IP ids remain on core Deployment.
CREATE TABLE plugin_netris.deployment_netris (
  deployment_id      TEXT PRIMARY KEY,
  netris_nat_rule_id INTEGER,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Resumable unassign checkpoint (the legacy VpcOperationCheckpoint). Each of the
-- unassign steps is marked done after it runs so a crash mid-way retries
-- idempotently.
CREATE TABLE plugin_netris.netris_checkpoint (
  deployment_id   TEXT PRIMARY KEY,
  completed_steps TEXT[] NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'in_progress',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Maps a core Device to its Netris hardware/server id. Legacy Brokkr stored this
-- as core `Device.netrisDeviceId`; we keep the Netris-specific mapping in the
-- plugin's own schema instead. Referenced by NetrisDeviceService.resolveNetrisServerId
-- for the VNET/server-cluster steps. (How rows get populated is not implemented yet.)
CREATE TABLE plugin_netris.device_server (
  device_id        TEXT PRIMARY KEY,
  netris_server_id INTEGER NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
