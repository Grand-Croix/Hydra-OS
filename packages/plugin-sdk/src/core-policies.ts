import type { TenantType } from './shared-types';

/** @experimental */
export interface InstanceOperatorCandidate {
  isInstanceOperator: boolean;
}

/** Decides whether an organization administers this instance. Core falls back to the stored designation.
 * @experimental */
export interface InstanceOperatorPolicy {
  isInstanceOperator(org: InstanceOperatorCandidate): boolean;
}

/** @experimental */
export interface OrgTypePolicy {
  getAllowedOrgTypes(): TenantType[];
}

/** @experimental */
export interface SupplyTenancyPolicy {
  maxSupplyTenants(): number;
}

/** Decides whether the hub serves the zone Telemetry tab. Core keeps it on; an edition that runs telemetry from its admin app turns it off.
 * @experimental */
export interface ZoneTelemetryPolicy {
  hubTabEnabled(): boolean;
}
