// Host expansion, synthetic topology, and control-host election.
//
// The real server populates topology from hwloc/lstopo, IB UFM, and vendor APIs
// (STACK-ARCHITECTURE.md, "Topology") and runs a placement solver over
// `topologyConstraints`. Neither lives here: this module expands the declared
// `hosts[]` into concrete host instances and synthesizes plausible, deterministic
// Device attributes so the wiring/topology data-flow is fully exercised end to
// end without real inventory. A real deployment swaps `expandHosts` for the
// solver + inventory lookup; the rest of the engine is unchanged.

import type { Host, Stack, TopologyProperty } from './schema.js';

export interface HostInstance {
  /** rentalId for bound hosts; an allocated device id, or a synthesized id for an
   *  unallocated provisionCount member. */
  id: string;
  name: string;
  roles: string[];
  /** True for provisionCount members (no real rental yet in this model). */
  provisioned: boolean;
  /**
   * Stable per-spec slot key for a provisionCount member (`h<hostIdx>-<member>`),
   * used to key the persisted fleet allocation and group placement constraints.
   * Undefined for rentalId-bound hosts.
   */
  slotKey?: string;
  /**
   * True for a provisionCount slot that has no real machine yet (no allocation).
   * The reconciler skips inventory refresh for these and they carry a synthetic id.
   */
  unallocated?: boolean;
  profile?: string;
  /** OS/layer image reference from the spec host — the OS to deploy on provision. */
  image: string;
  /** Existing hub SSH key ids to inject at provision time (from the spec host). */
  sshKeyIds: string[];
  /** Raw public keys to inject; registered for the tenant on first provision if unknown. */
  sshKeys: string[];
  /** Synthetic per-host topology attributes, keyed by TopologyProperty. */
  attrs: Record<TopologyProperty, string>;
}

const GPU_PROFILE = /gpu|h100|h200|a100|sxm|hgx/i;

/** Expand spec.hosts into concrete instances with synthetic topology. */
export function expandHosts(c: Stack): HostInstance[] {
  const instances: HostInstance[] = [];
  const allocations = c.metadata.allocations ?? {};
  c.spec.hosts.forEach((host, hostIdx) => {
    if (host.rentalId !== undefined) {
      instances.push(makeInstance(host.rentalId, host, hostIdx, 0, instances.length));
    } else {
      const count = host.provisionCount ?? 0;
      for (let n = 0; n < count; n++) {
        const slotKey = `h${hostIdx}-${n}`;
        // A persisted allocation binds this slot to a real device; otherwise it
        // stays a synthetic placeholder until the allocator fills it.
        const allocated = allocations[slotKey];
        const id = allocated ?? `${c.metadata.name}-${slotKey}`;
        const inst = makeInstance(id, host, hostIdx, n, instances.length);
        inst.slotKey = slotKey;
        if (allocated) {
          inst.provisioned = false; // has a real rental now (like a rentalId host)
          inst.unallocated = false;
        } else {
          inst.unallocated = true;
        }
        instances.push(inst);
      }
    }
  });
  return instances;
}

function makeInstance(id: string, host: Host, hostIdx: number, member: number, globalIdx: number): HostInstance {
  const isGpu = host.profile ? GPU_PROFILE.test(host.profile) : false;
  const gpuCount = isGpu ? 8 : 0;
  const name = host.rentalId ? `node-${sanitize(id)}` : `node-${hostIdx}-${member}`;
  const octet = 10 + globalIdx;
  const attrs: Record<TopologyProperty, string> = {
    name,
    ip: `10.0.0.${octet}`,
    gpuCount: String(gpuCount),
    gpuModel: isGpu ? 'H100-SXM' : '',
    numaNodes: isGpu ? '8' : '2',
    nvlinkPeers: isGpu ? '7' : '0',
    cpuCount: isGpu ? '112' : '32',
    memoryGiB: isGpu ? '2048' : '256',
    nic: `mlx5_${member % 8}`,
    networkIp: `10.10.0.${octet}`,
    networkNumaNode: String(member % (isGpu ? 8 : 2)),
    rdma: isGpu ? 'true' : 'false',
    mtu: '9000',
  };
  return {
    id,
    name,
    roles: [...host.roles],
    provisioned: host.rentalId === undefined,
    profile: host.profile,
    image: host.image,
    sshKeyIds: [...(host.sshKeyIds ?? [])],
    sshKeys: [...(host.sshKeys ?? [])],
    attrs,
  };
}

function sanitize(s: string): string {
  return (
    s
      .replace(/[^a-z0-9-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'host'
  );
}

/** All instances assigned to a role, in stable order. */
export function instancesForRole(instances: HostInstance[], role: string): HostInstance[] {
  return instances.filter((h) => h.roles.includes(role));
}

/**
 * Elect the control host for a per-role (ansible/terraform) step: "the first
 * host in the role, preferring non-GPU hosts", and sticky across cycles.
 * `sticky` carries the prior election; it is honored as long as the
 * elected host is still a member of the role.
 */
export function electControlHost(instances: HostInstance[], role: string, sticky?: string): HostInstance | undefined {
  const members = instancesForRole(instances, role);
  if (members.length === 0) return undefined;
  if (sticky) {
    const held = members.find((h) => h.id === sticky);
    if (held) return held;
  }
  const nonGpu = members.find((h) => h.attrs.gpuCount === '0');
  return nonGpu ?? members[0];
}
