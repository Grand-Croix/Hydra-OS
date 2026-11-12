import type { RejectedEntry } from '@repo/local-lab-contract';

import type { BareMetalMirror, FleetMirror } from './overlay-store';

type NodeSpec = { name: string; spec: Record<string, unknown> };
type Roster = Record<string, Record<string, unknown>>;

/** A fleet save as the overlay writer takes it. */
export type FleetDraft = {
  nodes: NodeSpec[];
  bmcDefaults?: { username: string; password: string };
  defaults?: { cpus: number | null; memory_mb: number | null; disk_gb: number | null; arch: string | null };
  network?: Record<string, string | boolean>;
  prune?: string[];
  baremetal?: { nics: string[]; arch: string; nodes: NodeSpec[] };
};

/** The stored state a draft is laid over. */
export type FleetDraftBase = {
  fleet: FleetMirror | null;
  zonesMeta: readonly { name: string; index: number }[];
  baremetal: BareMetalMirror | null;
};

const zoneOrder = (zonesMeta: FleetDraftBase['zonesMeta']): string[] =>
  [...zonesMeta].sort((a, b) => a.index - b.index).map((z) => z.name);

/** What a save stores: OverlayStoreService.setFleetConfig writes it and the engine dry run judges it. */
export function mergeFleetDraft(
  base: FleetDraftBase,
  input: FleetDraft,
): { fleet: FleetMirror; baremetal: BareMetalMirror | null; rejected: RejectedEntry[] } {
  const rejected: RejectedEntry[] = [];
  const desired = new Set(input.nodes.map((n) => n.name));
  // modules/fleet-topology.nix has `zones`, no top-level `nodes` — every node must carry a zone for renderOverlay to emit it.
  const firstZone = zoneOrder(base.zonesMeta)[0] ?? 'sim-zone';
  const zoneOf = (name: string, spec?: Record<string, unknown>): string => {
    const fromSpec = spec && typeof spec.zone === 'string' && spec.zone ? spec.zone : '';
    const cz = base.fleet?.nodes?.[name]?.zone;
    return fromSpec || (typeof cz === 'string' && cz ? cz : firstZone);
  };
  const nodes: Roster = {};
  // The engine derives data/BMC IPs from list position — ordering must never depend on the node name.
  input.nodes.forEach(({ name, spec }, i) => {
    nodes[name] = { ...spec, zone: zoneOf(name, spec), index: i };
  });
  const pruned = new Set(input.prune ?? []);
  for (const [name, node] of Object.entries(base.fleet?.nodes ?? {})) {
    if (desired.has(name) || pruned.has(name)) continue;
    nodes[name] = { enable: false, zone: zoneOf(name) };
    // the roster the client sent dropped it, but the overlay holds it out instead of losing it —
    // only a prune drops the line, so say so rather than answering a plain ok
    if (node.enable !== false) rejected.push({ path: `fleet.nodes.${name}`, reason: 'tombstoned' });
  }
  const defaults: Record<string, unknown> = { ...(base.fleet?.defaults ?? {}) };
  if (input.bmcDefaults?.username && input.bmcDefaults?.password) defaults.bmc = input.bmcDefaults;
  // null clears the default so the engine value applies; omitting the field leaves it untouched
  if (input.defaults) {
    for (const key of ['cpus', 'memory_mb', 'disk_gb', 'arch'] as const) {
      const v = input.defaults[key];
      if (v === null) delete defaults[key];
      else defaults[key] = v;
    }
  }
  const network = { ...(base.fleet?.network ?? {}), ...(input.network ?? {}) };
  let baremetal = base.baremetal;
  if (input.baremetal) {
    const bmNodes: Roster = {};
    input.baremetal.nodes.forEach(({ name, spec }, i) => {
      bmNodes[name] = { ...spec, index: i };
    });
    baremetal = { nics: input.baremetal.nics, arch: input.baremetal.arch, nodes: bmNodes };
  }
  return { fleet: { network, defaults, nodes }, baremetal, rejected };
}

/** A stored roster as modules/fleet-topology.nix lists it in fleet.yml: enabled entries only, ordered by zone
 *  (when zones are given) and then by `index`, each led by its name and without the Nix-only control fields. */
export function renderedRoster(roster: Roster, zonesMeta: FleetDraftBase['zonesMeta'] = []): Record<string, unknown>[] {
  const order = zoneOrder(zonesMeta);
  const zoneRank = (spec: Record<string, unknown>): number => {
    const rank = order.indexOf(String(spec.zone));
    return rank === -1 ? order.length : rank;
  };
  return Object.entries(roster)
    .filter(([, spec]) => spec.enable !== false)
    .sort(([, a], [, b]) => zoneRank(a) - zoneRank(b) || Number(a.index ?? 0) - Number(b.index ?? 0))
    .map(([name, spec]) => {
      const { enable, index, ...rest } = spec;
      void enable;
      void index;
      return { name, ...rest };
    });
}
