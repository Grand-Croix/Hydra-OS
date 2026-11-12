// Placement solver: checks already-expanded provisionCount HostInstances against their
// NVLinkDomain, NUMANode, Network and Fabric topology constraints.

import type { TopologyConstraint } from './schema.js';
import type { HostInstance } from './topology.js';

export interface PlacementViolation {
  /** Human-readable description of the unsatisfied constraint. */
  message: string;
  /** Whether this is a hard failure (error) or advisory (warning). */
  severity: 'error' | 'warning';
}

export interface PlacementResult {
  /** True when every hard constraint is satisfied. */
  ok: boolean;
  /** All violations (errors block reconciliation; warnings are informational). */
  violations: PlacementViolation[];
}

/**
 * Validate that the given `instances` satisfy every constraint in `constraints`.
 *
 * Call once per `provisionCount` host group (pass its instances and constraints).
 * An empty constraint list always returns `{ ok: true, violations: [] }`.
 */
export function checkPlacementConstraints(
  instances: HostInstance[],
  constraints: TopologyConstraint[],
): PlacementResult {
  if (constraints.length === 0 || instances.length === 0) {
    return { ok: true, violations: [] };
  }

  const violations: PlacementViolation[] = [];

  for (const constraint of constraints) {
    switch (constraint.kind) {
      case 'NVLinkDomain':
        checkNVLink(instances, constraint.require, violations);
        break;
      case 'NUMANode':
        checkNUMA(instances, constraint.require, violations);
        break;
      case 'Network':
        checkNetwork(instances, constraint.name, constraint.require, violations);
        break;
      case 'Fabric':
        checkFabric(instances, constraint.require, violations);
        break;
    }
  }

  const ok = violations.every((v) => v.severity !== 'error');
  return { ok, violations };
}

// ---------------------------------------------------------------------------
// Per-constraint checkers
// ---------------------------------------------------------------------------

/**
 * NVLinkDomain/same: every instance must have nvlinkPeers > 0, and all instances
 * must report the same nvlinkPeers count (indicating they are all inside one
 * NVSwitch domain of that width).
 */
function checkNVLink(instances: HostInstance[], _require: 'same', violations: PlacementViolation[]): void {
  const peerCounts = instances.map((h) => parseInt(h.attrs.nvlinkPeers, 10));
  const noNvlink = instances.filter((_h, i) => isNaN(peerCounts[i]) || peerCounts[i] <= 0);
  if (noNvlink.length > 0) {
    violations.push({
      message:
        `NVLinkDomain/same: ${noNvlink.length} instance(s) report nvlinkPeers=0 or unknown ` +
        `(${noNvlink.map((h) => h.id).join(', ')}) — NVLink co-location cannot be satisfied`,
      severity: 'error',
    });
    return; // no point checking uniformity if some have 0
  }
  const unique = new Set(peerCounts);
  if (unique.size > 1) {
    violations.push({
      message:
        `NVLinkDomain/same: instances report different nvlinkPeers counts [${[...unique].join(', ')}] ` +
        `— they do not share a single NVLink domain`,
      severity: 'error',
    });
  }
}

/**
 * NUMANode/same: every instance must report the same networkNumaNode value.
 * NUMANode/local: same check, but a mismatch is a warning (advisory locality).
 */
function checkNUMA(instances: HostInstance[], require: 'same' | 'local', violations: PlacementViolation[]): void {
  const numaNodes = instances.map((h) => h.attrs.networkNumaNode);
  const unique = new Set(numaNodes);
  if (unique.size > 1) {
    const severity = require === 'same' ? 'error' : 'warning';
    violations.push({
      message:
        `NUMANode/${require}: instances span multiple NUMA nodes [${[...unique].join(', ')}] — ` +
        (require === 'same'
          ? 'hard constraint cannot be satisfied'
          : 'NUMA locality preference cannot be satisfied (advisory)'),
      severity,
    });
  }
}

/**
 * Network/same: every instance's networkIp must be on the same /24 subnet.
 * Network/nonBlocking: additionally, rdma must be 'true' on every instance.
 */
function checkNetwork(
  instances: HostInstance[],
  networkName: string,
  require: 'same' | 'nonBlocking',
  violations: PlacementViolation[],
): void {
  // /24 subnet equality: compare the first three octets.
  const subnets = instances.map((h) => subnet24(h.attrs.networkIp));
  const unique = new Set(subnets);
  if (unique.size > 1) {
    violations.push({
      message:
        `Network("${networkName}")/${require}: instances are on different /24 subnets ` +
        `[${[...unique].join(', ')}] — network co-location cannot be satisfied`,
      severity: 'error',
    });
  }

  if (require === 'nonBlocking') {
    const noRdma = instances.filter((h) => h.attrs.rdma !== 'true');
    if (noRdma.length > 0) {
      violations.push({
        message:
          `Network("${networkName}")/nonBlocking: ${noRdma.length} instance(s) do not have RDMA ` +
          `(${noRdma.map((h) => h.id).join(', ')}) — non-blocking fabric requires RDMA`,
        severity: 'error',
      });
    }
  }
}

/**
 * Fabric/same: every instance must be on the same InfiniBand/RoCE fabric,
 * identified by the nic prefix (e.g. 'mlx5' — everything before the trailing '_N').
 * Fabric/nonBlocking: additionally, rdma must be 'true' on every instance.
 */
function checkFabric(
  instances: HostInstance[],
  require: 'same' | 'nonBlocking',
  violations: PlacementViolation[],
): void {
  const fabrics = instances.map((h) => nicFabric(h.attrs.nic));
  const unique = new Set(fabrics);
  if (unique.size > 1) {
    violations.push({
      message:
        `Fabric/${require}: instances report different fabric adapters [${[...unique].join(', ')}] ` +
        `— fabric co-location cannot be satisfied`,
      severity: 'error',
    });
  }

  if (require === 'nonBlocking') {
    const noRdma = instances.filter((h) => h.attrs.rdma !== 'true');
    if (noRdma.length > 0) {
      violations.push({
        message:
          `Fabric/nonBlocking: ${noRdma.length} instance(s) do not have RDMA ` +
          `(${noRdma.map((h) => h.id).join(', ')}) — non-blocking fabric requires RDMA`,
        severity: 'error',
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Attribute helpers
// ---------------------------------------------------------------------------

/** Extract the first three octets of an IPv4 address (the /24 subnet key). */
function subnet24(ip: string): string {
  const parts = ip.split('.');
  return parts.length >= 3 ? parts.slice(0, 3).join('.') : ip;
}

/**
 * Normalize a NIC name to its fabric family.
 * 'mlx5_0', 'mlx5_3' → 'mlx5'
 * 'ib0', 'ib1'       → 'ib'
 * Unrecognized names are returned as-is (so mismatches are still caught).
 */
function nicFabric(nic: string): string {
  const underscorePort = nic.match(/^(.+)_\d+$/);
  if (underscorePort) return underscorePort[1];
  const trailingPort = nic.match(/^([a-z]+)\d+$/i);
  return trailingPort ? trailingPort[1] : nic;
}

// ---------------------------------------------------------------------------
// Host-group solver: run constraints over every provisionCount group.
// ---------------------------------------------------------------------------

/**
 * Run placement constraint checks for all `provisionCount` host groups in a
 * Stack's expanded instance list. Each host spec entry that declares
 * `topologyConstraints` is checked independently against the instances it
 * produced.
 *
 * Returns a flat list of all violations across all groups, plus a combined
 * `ok` flag. Callers (e.g. `buildState`) should surface errors before starting
 * reconciliation.
 */
export interface GroupViolation extends PlacementViolation {
  /** Index of the host spec entry (hosts[N]) that produced this violation. */
  hostSpecIndex: number;
}

export interface SolverResult {
  ok: boolean;
  violations: GroupViolation[];
}

import type { Stack } from './schema.js';
import { instancesForRole } from './topology.js';

/**
 * Validate placement constraints for every provisionCount group in `c` using
 * the already-expanded `instances`. Called from `buildState` before the engine
 * starts reconciling.
 *
 * Instances that belong to a specific host spec index are identified by
 * synthesized id prefix (`${c.metadata.name}-h${hostIdx}-`), which `expandHosts`
 * uses for provisionCount members. rentalId-bound hosts have no constraints and
 * are skipped.
 */
export function solvePlacement(c: Stack, instances: HostInstance[]): SolverResult {
  const allViolations: GroupViolation[] = [];

  c.spec.hosts.forEach((host, hostIdx) => {
    if (!host.topologyConstraints || host.topologyConstraints.length === 0) return;
    // Only provisionCount groups may carry topologyConstraints (enforced by the
    // validator), so rentalId hosts are already excluded in practice. Belt+suspenders:
    if (host.rentalId !== undefined) return;

    // Collect the instances produced for this host spec entry. Prefer the stable
    // slotKey (`h<hostIdx>-…`) — once a slot is allocated its id becomes the device
    // id, so an id-prefix match would miss it — but fall back to the id prefix for
    // instances built without a slotKey.
    const prefix = `${c.metadata.name}-h${hostIdx}-`;
    const group = instances.filter((h) => (h.slotKey ? h.slotKey.startsWith(`h${hostIdx}-`) : h.id.startsWith(prefix)));

    if (group.length === 0) return; // provisionCount: 0 — no instances yet

    const result = checkPlacementConstraints(group, host.topologyConstraints);
    for (const v of result.violations) {
      allViolations.push({ ...v, hostSpecIndex: hostIdx });
    }
  });

  // A group may also be referenced by role. Provide a role-scoped helper for
  // callers that want to check constraints per-role rather than per-host-spec.
  void instancesForRole; // imported for callers; not used in the loop above

  const ok = allViolations.every((v) => v.severity !== 'error');
  return { ok, violations: allViolations };
}
