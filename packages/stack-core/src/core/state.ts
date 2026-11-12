// Runtime reconcile state — the in-memory model the engine mutates each cycle.
//
// Secret durability: the server stores nothing. This is
// reconcile bookkeeping, not a durable secret store. Routed runtime-born values
// are held only transiently here (the `outputs` map) to wire one step into the
// next for the current cycle; the durable copy lives on the producing node, and
// the server re-fetches via FetchOutput after a restart. Nothing here is meant
// to survive a process restart.

import type { Stack } from './schema.js';
import type { HostInstance } from './topology.js';

export type StackPhase =
  | 'Pending' // admitted, not yet reconciling (e.g. waiting on claims)
  | 'Reconciling' // actively converging
  | 'Fulfilled' // all roles converged, exports published
  | 'Degraded' // a step reported exit 255
  | 'Paused' // spec.paused — in-flight steps complete, no new dispatches
  | 'Removing'; // teardown in progress

export type StepInstanceStatus =
  | 'Pending' // not yet dispatchable (earlier steps / deps unmet)
  | 'Blocked' // dispatchable position reached but an input could not resolve
  | 'Running' // dispatched; agent reported in-progress (exit 75)
  | 'Succeeded' // exit 0
  | 'Failed' // transient nonzero — will retry
  | 'Degraded' // exit 255
  | 'Skipped'; // idempotent:false and already completed once

export type RolePhase = 'Pending' | 'Reconciling' | 'Fulfilled' | 'Degraded';

/** Per (role, step, target) runtime state. target = hostId (PER_HOST) or "@role" (PER_ROLE). */
export interface StepInstanceState {
  role: string;
  step: string;
  target: string;
  status: StepInstanceStatus;
  /** Last dispatch correlation id (proto DispatchStep.dispatch_id). */
  dispatchId?: string;
  /** Last terminal exit code, if any. */
  exitCode?: number;
  /** Set once an idempotent:false step has succeeded (the "completed once" record). */
  completedOnce: boolean;
  /** Image digest that produced the completed-once record (for the graph view). */
  completedImage?: string;
  /** Why a Blocked instance is blocked. */
  blockedReason?: string;
  /** Consecutive transient failures, for backoff. */
  retries: number;
  /** Most recent ReturnLogs pointer (diagnostic only). */
  logPointer?: string;
  lastUpdated: number;
}

export interface ClaimState {
  reference: string;
  kind: string;
  provision: boolean;
  active: boolean;
}

export interface RoleState {
  name: string;
  phase: RolePhase;
  /** Sticky control-host election for per-role steps. */
  controlHostId?: string;
}

export interface StackState {
  spec: Stack;
  phase: StackPhase;
  hosts: HostInstance[];
  /** topological role order, computed once at admission. */
  roleOrder: string[];
  roles: Map<string, RoleState>;
  claims: Map<string, ClaimState>;
  steps: Map<string, StepInstanceState>;
  /**
   * Transient routed outputs: `${role} ${step} ${output}` -> captured value.
   * Held only to wire downstream inputs this run — NOT a durable store.
   */
  outputs: Map<string, string>;
  /** Published capability surfaces once Fulfilled: capabilityName -> surface -> value. */
  publishedExports: Record<string, Record<string, string>>;
  admittedAt: number;
  lastReconciledAt?: number;
  /** True once every role reached Fulfilled at least once. */
  converged: boolean;
  /** Monotonic counter for fresh dispatch ids (proto DispatchStep.dispatch_id). */
  dispatchSeq: number;
}

export function stepInstanceKey(role: string, step: string, target: string): string {
  return `${role}::${step}::${target}`;
}

// Outputs are keyed by their PRODUCING target, not just (role, step, output):
// a PER_HOST step runs on every host in its role and each host captures its own
// value, so collapsing them into one key silently dropped all but the
// last-written one. The producer target is the hostId (PER_HOST) or "@role"
// (PER_ROLE). The NUL separator keeps names containing spaces from colliding.
const OUTPUT_SEP = '\u0000';

export function outputKey(role: string, step: string, output: string, target: string): string {
  return [role, step, output, target].join(OUTPUT_SEP);
}

/** Prefix matching every producing target's value for one (role, step, output). */
export function outputKeyPrefix(role: string, step: string, output: string): string {
  return [role, step, output, ''].join(OUTPUT_SEP);
}

/** All producing targets (+ values) recorded for one (role, step, output). */
export function outputsFor(
  outputs: Map<string, string>,
  role: string,
  step: string,
  output: string,
): { target: string; value: string }[] {
  const prefix = outputKeyPrefix(role, step, output);
  const found: { target: string; value: string }[] = [];
  for (const [k, value] of outputs) {
    if (k.startsWith(prefix)) found.push({ target: k.slice(prefix.length), value });
  }
  return found;
}

/** The synthetic target id used for a PER_ROLE step (one logical instance per role). */
export function roleTarget(role: string): string {
  return `@${role}`;
}
