import { JobType } from '@repo/database/enums';

const GATED_JOB_TYPES = [
  JobType.Provision,
  JobType.Reprovision,
  JobType.Reboot,
  JobType.PowerOn,
  JobType.PowerOff,
] as const;

export type MaintenanceGatedJobType = (typeof GATED_JOB_TYPES)[number];

/** Job types the hub's `LifecycleService.run()` refuses with 409 inside a device or zone maintenance window. */
export const MAINTENANCE_GATED_JOB_TYPES: ReadonlySet<JobType> = new Set<JobType>(GATED_JOB_TYPES);

/** Deprovision stays out of the job-type set so customer end-rental is open; the hub's operator adapter gates its own deprovisions. */
export const OPERATOR_DEPROVISION_MAINTENANCE_GATE = 'OperatorDeprovision';

export type MaintenanceGatedAction = MaintenanceGatedJobType | typeof OPERATOR_DEPROVISION_MAINTENANCE_GATE;

/** Maps each route that spreads `maintenanceGatedErrorResponses` to the gated actions its handler can reach. */
export type MaintenanceGatedRouteMap<RouteKey extends PropertyKey> = {
  readonly [K in RouteKey]?: readonly [MaintenanceGatedAction, ...MaintenanceGatedAction[]];
};

export function maintenanceGatedActions(routes: MaintenanceGatedRouteMap<string>): ReadonlySet<MaintenanceGatedAction> {
  return new Set(Object.values(routes).flatMap((actions) => actions ?? []));
}
