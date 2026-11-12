import { type ApplyClass } from './schemas/stack';

export type ApplyAction =
  | { kind: 'reload'; group: 'hub' | 'spoke' }
  | { kind: 'redeploy' }
  | { kind: 'stack-op'; opId: string };

/** The one action that clears each class of outstanding work. `null` means no action exists because
 *  none is needed: nothing reads an inert knob, and an auto knob applied itself on save. */
export const APPLY_ACTION: Record<ApplyClass, ApplyAction | null> = {
  inert: null,
  auto: null,
  'reload-hub': { kind: 'reload', group: 'hub' },
  'reload-spoke': { kind: 'reload', group: 'spoke' },
  redeploy: { kind: 'redeploy' },
  'fleet-op': { kind: 'stack-op', opId: 'fleet-apply' },
  // the fleet apply restarts the spoke itself when the network moved, since the spoke reads it at start
  'fleet-net': { kind: 'stack-op', opId: 'fleet-apply' },
  'rebind-recreate': { kind: 'redeploy' },
  reslot: { kind: 'redeploy' },
  'zone-seed': { kind: 'stack-op', opId: 'zone-seed' },
  // the bridge roster is fixed at bring-up, so only a recreate adds, drops or renames a bridge
  'zone-roster': { kind: 'redeploy' },
  'datastore-reset': { kind: 'stack-op', opId: 'reinit' },
};

const RELOADS = ['inert', 'auto', 'reload-hub', 'reload-spoke'] as const;
// stack-up re-runs the seed tasks and regenerates the bridge roster, so a recreate reaches both zone classes
const RECREATES = [...RELOADS, 'redeploy', 'rebind-recreate', 'zone-seed', 'zone-roster'] as const;

/** Which classes an apply actually reaches. Rank cannot answer this: `reload-hub` and `reload-spoke`
 *  tie at 3, so a ceiling comparison lets a hub reload clear a spoke path it never restarted. */
export const APPLY_SATISFIES: Record<ApplyClass, readonly ApplyClass[]> = {
  inert: ['inert'],
  auto: ['inert', 'auto'],
  'reload-hub': ['inert', 'auto', 'reload-hub'],
  'reload-spoke': ['inert', 'auto', 'reload-spoke'],
  redeploy: [...RELOADS, 'redeploy'],
  // a fleet apply drives libvirt, restarting no hub or spoke process, so it reaches only its own class
  'fleet-op': ['inert', 'auto', 'fleet-op'],
  // only a fleet apply that also restarted the spoke records this, and that restart re-reads the fleet
  // file but re-renders no overlay env, so it reaches no spoke reload
  'fleet-net': ['inert', 'auto', 'fleet-op', 'fleet-net'],
  // a plain recreate keeps the staged fleet file (stack-up only `cp -n` seeds it), so its bridges re-read
  // the last applied network; the reslot teardown deletes that file, so stack-up stages the saved one
  'rebind-recreate': RECREATES,
  reslot: [...RECREATES, 'reslot', 'fleet-net'],
  // the op seeds the hub row, the acl user and the token, then restarts the bridges — so it reaches
  // the spoke reload, but not the hub, which it never touches
  'zone-seed': ['inert', 'auto', 'reload-spoke', 'zone-seed'],
  'zone-roster': RECREATES,
  // reinit comes back up through the whole init dag, but on the slot it already holds: stack-claim.sh
  // refuses a slot that differs from the applied stamp, so only the reslot chain moves a stack
  'datastore-reset': [...RECREATES, 'fleet-op', 'fleet-net', 'datastore-reset'],
};

export const applySatisfies = (performed: ApplyClass, outstanding: ApplyClass): boolean =>
  APPLY_SATISFIES[performed].includes(outstanding);

/** A class that cannot apply while another is pending. The zone seed runs against the running bridge
 *  roster, so it waits on a roster change, whose recreate seeds on the way up. */
export const APPLY_BLOCKED_BY: Partial<Record<ApplyClass, readonly ApplyClass[]>> = {
  'zone-seed': ['zone-roster'],
};
