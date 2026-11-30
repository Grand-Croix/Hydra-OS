import { ServerLifecycleStatus } from '@repo/database';
import type { DeviceContext } from '../../device-context/device-context.types';
import type { NetplanPhase } from '../netplan.service';

/**
 * The three lifecycle booleans VPC rendering branches on. They flip
 * default-route metrics on customer traffic, so they are modelled explicitly
 * rather than being re-derived inline at each of the eleven metric sites.
 *
 *   isDiscovery      = the render is for the live (rescue/discovery) OS
 *   isDeprovisioning = lifecycle is DEPROVISIONING or INVENTORY, or isDiscovery
 *
 * Hydra OS has no live "current platform" column, so `isDiscovery` comes from the
 * render `phase`: `live` IS the in-rescue/discovery render.
 */
export interface VpcLifecycle {
  /** Rendering the in-rescue/discovery config. Gates north-south config and bonding. */
  isDiscovery: boolean;
  /**
   * Includes `isDiscovery`: a discovery render is always treated as
   * deprovisioning for metric purposes.
   */
  isDeprovisioning: boolean;
  isFailed: boolean;
}

const DEPROVISIONING_LIFECYCLE: ReadonlySet<ServerLifecycleStatus> = new Set([
  ServerLifecycleStatus.DEPROVISIONING,
  ServerLifecycleStatus.INVENTORY,
]);

export function deriveVpcLifecycle(ctx: DeviceContext, phase: NetplanPhase): VpcLifecycle {
  const lifecycleStatus = ctx.device.server?.lifecycleStatus ?? null;
  const isDiscovery = phase === 'live';

  return {
    isDiscovery,
    isDeprovisioning: isDiscovery || (lifecycleStatus !== null && DEPROVISIONING_LIFECYCLE.has(lifecycleStatus)),
    isFailed: lifecycleStatus === ServerLifecycleStatus.FAILED,
  };
}
