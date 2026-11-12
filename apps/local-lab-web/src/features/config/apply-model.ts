import {
  APPLY_ACTION,
  APPLY_CLASS_RANK,
  applyClassFor,
  type ApplyAction,
  type ApplyClass,
  type ApplyPlan,
  type FleetPending,
  type StackPending,
} from '@/contract';
import { fmtSpan } from '@/lib/format';
import { pendingChangeCount } from '@/lib/pending';

/** Which form owns a row, so a dirty form blocks only its own domain. Editing a stack knob does not
 *  make a fleet apply unsafe. */
export type ApplyDomain = 'stack' | 'fleet' | 'zones';

export interface ApplyRow {
  id: string;
  domain: ApplyDomain;
  /** What is waiting — the paths, or the fleet's own drift counts. */
  detail: string;
  /** What the apply costs, in the operator's words. */
  cost: string;
  /** Button text, before the destructive suffix. */
  label: string;
  /** Null means no action exists. The row names the work and offers no button. */
  action: ApplyAction | null;
  destructive: boolean;
  blockedBy: string | null;
  /** Ordered work the action performs, for the disclosure. Empty for a single-step apply. */
  steps: { id: string; label: string; why: string }[];
}

/** What applying each class actually costs. The record is total over the enum, so a class added to
 *  the contract is a type error here rather than a blank line. */
const COST: Record<ApplyClass, string> = {
  inert: 'nothing reads this — applying changes nothing',
  auto: 'already applied on save',
  'reload-hub': 'needs a hub reload',
  'reload-spoke': 'needs a spoke reload',
  redeploy: 'needs a redeploy',
  'fleet-op': 'needs a fleet apply',
  'fleet-net': 'needs a fleet apply, which also restarts the spoke so it reads the new network',
  'rebind-recreate': 'needs a full recreation — a reload cannot pick it up',
  reslot: 'needs a full recreation on the new port band',
  'zone-seed': 'needs the zone seed, which also restarts the bridges',
  'zone-roster': 'needs a full recreation — a zone roster change adds, drops or renames bridges',
  'datastore-reset': 'needs a datastore reset, which wipes the hub DB and Redis',
};

/** Every distinct class, strongest first. Rank cannot pick one for the operator: reload-hub and
 *  reload-spoke tie, so naming only the strongest hides a reload that still has to run. */
export const applyCosts = (classes: readonly ApplyClass[]): string[] =>
  [...new Set(classes)].sort((a, b) => APPLY_CLASS_RANK[b] - APPLY_CLASS_RANK[a]).map((cls) => COST[cls]);

export const APPLY_DOMAIN: Record<ApplyClass, ApplyDomain> = {
  inert: 'stack',
  auto: 'stack',
  'reload-hub': 'stack',
  'reload-spoke': 'stack',
  redeploy: 'stack',
  'fleet-op': 'fleet',
  'fleet-net': 'fleet',
  'rebind-recreate': 'stack',
  reslot: 'stack',
  'zone-seed': 'zones',
  'zone-roster': 'zones',
  'datastore-reset': 'stack',
};

const DESTRUCTIVE: ReadonlySet<ApplyClass> = new Set<ApplyClass>(['datastore-reset']);

const blockOf = (domain: ApplyDomain, dirtyDomain: ApplyDomain | null): string | null =>
  dirtyDomain === domain ? 'save first' : null;

/** Rows the panel renders, strongest first. A read that failed and a stack that is clean both return
 *  none, so the caller must report the failure itself rather than let an empty list stand for it. */
export function applyRows(input: {
  pending: StackPending | null;
  fleet?: FleetPending | null;
  /** The engine's plan for the applied-vs-desired drift; it alone knows a full rebuild's reason and time. */
  plan?: ApplyPlan | null;
  dirtyDomain?: ApplyDomain | null;
}): ApplyRow[] {
  const { pending, fleet } = input;
  const dirtyDomain = input.dirtyDomain ?? null;
  const rows: ApplyRow[] = pending !== null && pending.seeded ? stackRows(pending, dirtyDomain) : [];
  if (fleet == null || fleet.inSync) return rows;
  const isFleetStackRow = (r: ApplyRow) => FLEET_STACK_ROWS.has(r.id);
  if (FLEET_OP[fleet.severity] !== 'fleet-apply') {
    // fleet-apply refuses while a plane change is pending, so these rows cannot run before it
    const blocked = rows.map((r) =>
      isFleetStackRow(r) ? { ...r, blockedBy: r.blockedBy ?? 'apply the plane change first' } : r,
    );
    return [...blocked, fleetRow(fleet, input.plan ?? null, dirtyDomain, NOTHING_FOLDED)];
  }
  // one fleet apply clears these too, so a second button for the same op would only race the first
  const folded = rows.filter(isFleetStackRow);
  return [
    ...rows.filter((r) => !isFleetStackRow(r)),
    fleetRow(fleet, input.plan ?? null, dirtyDomain, {
      paths: folded.map((r) => r.detail),
      net: folded.some((r) => r.id === 'fleet-net'),
    }),
  ];
}

const FLEET_STACK_ROWS: ReadonlySet<string> = new Set<ApplyClass>(['fleet-net', 'fleet-op']);

type Folded = { paths: string[]; net: boolean };
const NOTHING_FOLDED: Folded = { paths: [], net: false };

function stackRows(pending: StackPending, dirtyDomain: ApplyDomain | null): ApplyRow[] {
  const byClass = new Map<ApplyClass, string[]>();
  const unclassified: string[] = [];
  for (const path of pending.savedNotApplied.paths) {
    const cls = applyClassFor(path);
    if (cls === null) {
      unclassified.push(path);
      continue;
    }
    byClass.set(cls, [...(byClass.get(cls) ?? []), path]);
  }

  const rows: ApplyRow[] = [...byClass.entries()]
    .sort(([a], [b]) => APPLY_CLASS_RANK[b] - APPLY_CLASS_RANK[a])
    .map(([cls, paths]) => ({
      id: cls,
      domain: APPLY_DOMAIN[cls],
      detail: paths.join(' · '),
      cost: COST[cls],
      label: 'Apply',
      action: APPLY_ACTION[cls],
      destructive: DESTRUCTIVE.has(cls),
      blockedBy: blockOf(APPLY_DOMAIN[cls], dirtyDomain),
      steps: cls === 'zone-seed' ? pending.zoneSteps : [],
    }));

  if (unclassified.length > 0) {
    rows.push({
      id: 'unclassified',
      domain: 'stack',
      detail: unclassified.join(' · '),
      cost: 'no rule owns this path, so its cost is unknown — a redeploy is the safe move',
      label: 'Apply',
      action: null,
      destructive: false,
      blockedBy: null,
      steps: [],
    });
  }

  // the latch is armed by a write, and a plain reload cannot pick it up — so it is its own row unless a
  // recreate row already carries the same demand.
  if (pending.rebindArmed && !byClass.has('rebind-recreate')) {
    rows.push({
      id: 'rebind',
      domain: 'stack',
      detail: 'a datastore or LAN binding moved',
      cost: COST['rebind-recreate'],
      label: 'Apply',
      action: APPLY_ACTION['rebind-recreate'],
      destructive: false,
      blockedBy: blockOf('stack', dirtyDomain),
      steps: [],
    });
  }

  if (pending.unknownSince !== null) {
    rows.push({
      id: 'unknown',
      domain: 'stack',
      detail: `the overlay changed at ${pending.unknownSince} and this control center did not write it`,
      cost: 'what is outstanding cannot be told, so a redeploy is the safe move',
      label: 'Apply',
      action: { kind: 'redeploy' },
      destructive: false,
      blockedBy: blockOf('stack', dirtyDomain),
      steps: [],
    });
  }

  if (pending.restart.status === 'failed' || pending.restart.status === 'stale') {
    rows.push({
      id: 'restart',
      domain: 'stack',
      detail: `the last stack recreation is ${pending.restart.status}`,
      cost:
        pending.restart.status === 'failed'
          ? 'read the log before running anything else'
          : 'it passed the stale bound, so read the log rather than wait',
      label: 'Apply',
      action: null,
      destructive: false,
      blockedBy: null,
      steps: [],
    });
  }
  return rows;
}

/** Which stack op clears each severity. Total over the contract enum, so a severity added there is a
 *  type error here rather than a silent fall-through to the plain fleet apply. */
export const FLEET_OP: Record<FleetPending['severity'], 'fleet-apply' | 'fleet-planes-apply'> = {
  'in-sync': 'fleet-apply',
  'hot-appliable': 'fleet-apply',
  'needs-full-rebuild': 'fleet-apply',
  'planes-change': 'fleet-planes-apply',
  // the fleet apply's rebake step re-bakes on a stale chain stamp; the planes apply short-circuits on a matching plane set
  'stale-bake': 'fleet-apply',
};

// the coarse severity can overstate: the planner may refine it to per-node ops, and only it knows the time
const fullRebuildCost = (plan: ApplyPlan | null): string =>
  plan === null ? 'needs a full rebuild' : `${plan.reason ?? 'per-node ops only'} · about ${fmtSpan(plan.etaSec)}`;

const DEGRADED_COST = 'the drift check failed, so the cost is unknown — the apply re-plans when it runs';
const SPOKE_RESTART = 'also restarts the spoke so it reads the new network';

const wipeLabel = (plan: ApplyPlan): string => {
  const names = plan.items.filter((i) => i.dataLoss).map((i) => i.name);
  if (names.length === 1) return `Apply (wipes ${names[0]}'s disk)`;
  return `Apply (wipes ${names.length > 2 ? `${names.length} nodes'` : names.join(' and ') + "'s"} disks)`;
};

/** Button label and destructive flag: the live plan when it is in, else the coarse severity. */
function fleetVerdict(fleet: FleetPending, plan: ApplyPlan | null): { label: string; destructive: boolean } {
  if (fleet.severity === 'planes-change') return { label: 'Apply planes', destructive: true };
  if (fleet.severity === 'stale-bake') return { label: 'Apply', destructive: false };
  if (plan === null) {
    const full = fleet.severity === 'needs-full-rebuild';
    return { label: full ? 'Apply (full rebuild)' : 'Apply', destructive: full };
  }
  if (plan.fallbackFullRebuild) return { label: 'Apply (full rebuild)', destructive: true };
  if (plan.dataLoss) return { label: wipeLabel(plan), destructive: true };
  return { label: 'Apply', destructive: false };
}

/** The coarse verdict from the severity alone. The pending banner reads it, so a fleet apply has one label on every page. */
export const severityVerdict = (fleet: FleetPending): { label: string; destructive: boolean } =>
  fleetVerdict(fleet, null);

function fleetCost(fleet: FleetPending, plan: ApplyPlan | null): string {
  if (fleet.severity === 'needs-full-rebuild') return fullRebuildCost(plan);
  if (fleet.severity === 'planes-change') return 'needs the fleet-planes apply, which needs sudo';
  if (fleet.severity === 'stale-bake') return 'needs a fleet apply, which re-bakes iPXE';
  return plan === null ? COST['fleet-op'] : `${COST['fleet-op']} · about ${fmtSpan(plan.etaSec)}`;
}

// a failed drift check reports needs-full-rebuild with an empty digest and a note; it is not a real rebuild
const isDegraded = (fleet: FleetPending): fleet is FleetPending & { note: string } =>
  fleet.desiredDigest === '' && fleet.note !== null;

function fleetRow(
  fleet: FleetPending,
  plan: ApplyPlan | null,
  dirtyDomain: ApplyDomain | null,
  folded: Folded,
): ApplyRow {
  const planesChange = fleet.severity === 'planes-change';
  const staleBake = fleet.severity === 'stale-bake';
  const degraded = isDegraded(fleet);
  const n = pendingChangeCount(fleet);
  const parts = [
    fleet.summary.added && `${fleet.summary.added} added`,
    fleet.summary.removed && `${fleet.summary.removed} removed`,
    fleet.summary.changed && `${fleet.summary.changed} changed`,
    fleet.network.changed && 'network',
  ].filter(Boolean);
  const detail = degraded
    ? fleet.note
    : planesChange
      ? 'the desired fleet planes differ from the applied ones'
      : staleBake
        ? (fleet.note ?? 'the baked boot binaries no longer name this stack')
        : parts.join(', ') || fleet.note || `${n} pending`;
  const cost = degraded ? DEGRADED_COST : fleetCost(fleet, plan);
  // fail closed: the confirm modal prompts on a plan it cannot read anyway
  const verdict = degraded ? { label: 'Apply', destructive: true } : fleetVerdict(fleet, plan);
  return {
    id: planesChange ? 'fleet-planes' : staleBake ? 'fleet-bake' : 'fleet',
    domain: 'fleet',
    detail: [detail, ...folded.paths].join(' · '),
    cost: folded.net ? `${cost} · ${SPOKE_RESTART}` : cost,
    label: verdict.label,
    action: { kind: 'stack-op', opId: FLEET_OP[fleet.severity] },
    destructive: verdict.destructive,
    blockedBy: blockOf('fleet', dirtyDomain),
    steps: [],
  };
}
