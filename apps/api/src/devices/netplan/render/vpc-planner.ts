/**
 * Route metric rules for the netplan renderer, unit-tested on their own because a mistake here yields a
 * plausible-looking file that sends traffic out the wrong gateway.
 */

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

/**
 * Every VPC metric rule, one function per site, named after where it applies.
 *
 * The constants are the whole point of this module: 50 vs 300 on a north-south
 * bond decides whether a deprovisioning host still attracts customer traffic,
 * and the VLAN secondary offset on VPC servers is +50 where everything else uses +500.
 */
export const VPC_DEPROVISIONING_METRIC = 300;
export const VPC_NORTHSOUTH_BOND_METRIC = 50;
export const VPC_INBAND_FALLBACK_METRIC = 100;
export const VPC_NORTHSOUTH_OFFSET = 100;
export const VPC_VLAN_SECONDARY_OFFSET = 50;
/** How far a non-primary prefix's default route ranks behind the primary's, everywhere but VPC servers. */
export const SECONDARY_OFFSET = 500;
export const VPC_INBAND_ADDITIONAL_OFFSET = 100;

/** North-south bond default route. It always carries a metric. */
export function northSouthBondMetric(isDeprovisioning: boolean): number {
  return isDeprovisioning ? VPC_DEPROVISIONING_METRIC : VPC_NORTHSOUTH_BOND_METRIC;
}

/**
 * Configured ethernet default route. A THREE-way branch, not
 * two: north-south, then in-band, then everything else:
 *
 *   north-south + deprovisioning -> 300
 *   north-south                  -> NO METRIC LINE
 *   in-band + deprovisioning     -> NO METRIC LINE
 *   in-band                      -> routingPriority else counter + 100
 *   otherwise                    -> routingPriority else counter
 *
 * Returns null for the cases that emit no metric. The caller advances the
 * counter for every default route either way.
 */
export function ethernetMetric(
  opts: { isNorthSouth: boolean; isInBand: boolean; isDeprovisioning: boolean; routingPriority: number | null },
  counter: number,
): number | null {
  if (opts.isNorthSouth) {
    if (opts.isDeprovisioning) return VPC_DEPROVISIONING_METRIC;
    return null;
  }
  if (opts.isInBand) {
    if (opts.isDeprovisioning) return null;
    return opts.routingPriority ?? counter + VPC_NORTHSOUTH_OFFSET;
  }
  return opts.routingPriority ?? counter;
}

/**
 * The in-band fallback route. Note the destination: it is
 * `10.0.0.0/8`, NOT a default route, and it always carries metric 100.
 */
export const VPC_INBAND_FALLBACK_ROUTE = { to: '10.0.0.0/8', metric: VPC_INBAND_FALLBACK_METRIC };

/**
 * Additional routes are deduped by `to|via` across an interface's configs, and
 * suppressed entirely on north-south interfaces.
 */
export function dedupeAdditionalRoutes<R extends { to: string; via: string }>(routes: R[]): R[] {
  const seen = new Set<string>();
  return routes.filter((r) => {
    const key = `${r.to}|${r.via}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Default routes are deduped by gateway across an interface's configs, so two
 * IPs sharing a gateway yield ONE default route.
 */
export function dedupeByGateway<C extends { router: string | null }>(configs: C[]): C[] {
  const seen = new Set<string>();
  return configs.filter((c) => {
    if (!c.router || seen.has(c.router)) return false;
    seen.add(c.router);
    return true;
  });
}

/**
 * VLAN sub-interface default route, and the role ranking every non-north-south default route
 * shares: a non-primary prefix sits `secondaryOffset` behind the primary, +50 on VPC servers and +500 everywhere
 * else.
 */
export function vlanMetric(
  opts: {
    isNorthSouth: boolean;
    isDeprovisioning: boolean;
    routingPriority: number | null;
    role: string;
    secondaryOffset?: number;
  },
  counter: number,
): number {
  if (opts.isNorthSouth) {
    if (opts.isDeprovisioning) return VPC_DEPROVISIONING_METRIC;
    return opts.routingPriority ?? counter + VPC_NORTHSOUTH_OFFSET;
  }
  if (opts.routingPriority !== null) return opts.routingPriority;
  return opts.role === 'primary' ? counter : counter + (opts.secondaryOffset ?? VPC_VLAN_SECONDARY_OFFSET);
}

/** Synthesized l3-route metric, bumped for in-band interfaces. */
export function additionalRouteMetric(baseMetric: number, isInBand: boolean): number {
  return isInBand ? baseMetric + VPC_INBAND_ADDITIONAL_OFFSET : baseMetric;
}
