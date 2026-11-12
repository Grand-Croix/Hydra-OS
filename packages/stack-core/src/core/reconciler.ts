// Reconciler: a WAVE walks roles in dependency order, dispatches every eligible step slice, and folds
// results back into state. The engine runs one wave per cycle (level-triggered).

import type { InventoryClient } from '../inventory/client.js';
import { topoSortRoles } from './graph.js';
import { resolveStepInputs, type CapabilityResolver, type ResolveContext } from './inputs.js';
import { solvePlacement } from './placement.js';
import type { Clock, Dispatcher, Logger, OutputSpec, Scope, StepDispatch, StepResult } from './ports.js';
import { scopeOf, type Role, type Stack, type Step } from './schema.js';
import {
  outputKey,
  roleTarget,
  stepInstanceKey,
  type ClaimState,
  type RoleState,
  type StackState,
  type StepInstanceState,
  type StepInstanceStatus,
} from './state.js';
import { electControlHost, expandHosts, instancesForRole, type HostInstance } from './topology.js';
import { assertValidStack } from './validate.js';

export interface ReconcileOptions {
  /** Sim/dev: mark `requires` claims Active immediately instead of calling the Broker API. */
  autoProvisionClaims: boolean;
  /** Re-dispatch already-succeeded idempotent steps (steady-state, level-triggered). */
  reaffirmIdempotent: boolean;
  /** Wave cap for reconcileToConvergence so a one-shot run always terminates. */
  maxWaves: number;
  /**
   * Default reconcile cadence (ms): how often `tick()` runs a wave over a
   * stack that does not set its own `spec.reconcileIntervalSeconds`. The
   * engine wakes more often than this; a stack is only reconciled when its
   * effective interval has elapsed since its last wave.
   */
  defaultReconcileIntervalMs: number;
}

export const DEFAULT_OPTIONS: ReconcileOptions = {
  autoProvisionClaims: true,
  reaffirmIdempotent: false,
  maxWaves: 50,
  defaultReconcileIntervalMs: 30_000,
};

/**
 * Resolver for data-center-provisioned (`provision: true`) claims. Called once
 * per inactive provision claim per wave; returns true when the external broker
 * has signalled the claim is Active (the stack created the claim, the broker
 * fulfilled it). Receives the stack uid so the resolver can look up the
 * right per-stack activation record. Omitted → only the sim path
 * (autoProvisionClaims) can activate provision:true claims.
 */
export type ProvisionClaimResolver = (stackUid: string, reference: string, kind: string) => boolean;

export interface ReconcileDeps {
  dispatcher: Dispatcher;
  logger: Logger;
  clock: Clock;
  options: ReconcileOptions;
  /**
   * Published capabilities across all admitted stacks, for resolving
   * stack-provided claims (a consumer's `requires` of kind K is satisfied
   * by any stack publishing a capability of kind K). Omitted → only the
   * sim path (autoProvisionClaims) can activate claims.
   */
  capabilities?: CapabilityResolver;
  /**
   * Resolver for data-center-provisioned (`provision: true`) claims. The engine
   * calls this once per inactive provision claim per wave; when it returns true
   * the claim is marked Active and dependent steps become eligible to dispatch.
   * In production this is wired to the Broker API activation signal (e.g. an
   * external callback that flips the claim once the data-center system is ready).
   * Omitted → only the sim path (autoProvisionClaims) activates provision:true
   * claims.
   */
  provisionClaimResolver?: ProvisionClaimResolver;
  /**
   * Real inventory client: when set, the reconciler fetches device attributes
   * from the brokkr-app API at the start of each wave for rentalId-bound hosts
   * and patches their topology attrs with the real values (IP, GPU count/model,
   * CPU count, RAM). Omitted → synthetic attrs from expandHosts() are used.
   */
  inventoryClient?: InventoryClient;
  /**
   * True when a FleetAllocator is configured (real fleet). Then a `provisionCount`
   * host slot that hasn't bound to a real device is a synthetic placeholder the
   * stack is still waiting on — so the stack must NOT report Fulfilled until every
   * such slot is allocated. Omitted/false → the standalone "synthetic placeholders
   * are terminal" behaviour (CLI/sim/tests with no allocator) is preserved.
   */
  allocatorConfigured?: boolean;
  /**
   * Observer mode (pull architecture): when true the hub does NOT push-dispatch —
   * the agents pull their composition (Control.GetComposition) and
   * self-reconcile on the mesh. Per-step status enters the engine ONLY via
   * `applyReportedStatuses` (fed by the agents' advisory StatusReports), and
   * `tick()` skips `reconcileWave` entirely. Omitted/false → the classic
   * push-dispatch reconcile (sim/CLI/tests).
   */
  observeExternalStatus?: boolean;
}

/** Admit a Stack: structural+semantic validation, host expansion, fresh state. */
export function buildState(input: Stack, clock: Clock): StackState {
  assertValidStack(input);
  const hosts = expandHosts(input);

  // Run the placement solver over every provisionCount host group that declares
  // topologyConstraints. Hard violations (severity:'error') are fatal — the
  // Stack cannot be admitted with a layout that violates its constraints.
  const placement = solvePlacement(input, hosts);
  if (!placement.ok) {
    const lines = placement.violations
      .filter((v) => v.severity === 'error')
      .map((v) => `  hosts[${v.hostSpecIndex}]: ${v.message}`);
    throw new Error(`Stack "${input.metadata.name}" failed placement constraint validation:\n${lines.join('\n')}`);
  }
  const roleOrder = topoSortRoles(input.spec.roles);
  const roles = new Map<string, RoleState>(roleOrder.map((name) => [name, { name, phase: 'Pending' } as RoleState]));
  const claims = new Map<string, ClaimState>(
    (input.spec.requires ?? []).map((r) => [
      r.reference,
      { reference: r.reference, kind: r.kind, provision: r.provision === true, active: false },
    ]),
  );
  return {
    spec: input,
    phase: 'Pending',
    hosts,
    roleOrder,
    roles,
    claims,
    steps: new Map(),
    outputs: new Map(),
    publishedExports: {},
    admittedAt: clock.now(),
    converged: false,
    dispatchSeq: 0,
  };
}

/**
 * Refresh topology attrs for rentalId-bound hosts from real inventory.
 * Called at the start of each reconcile wave when an inventoryClient is
 * configured. For each host that has a rentalId (provisioned === false),
 * we fetch the device record and merge real attrs over the synthetic ones.
 * Errors are non-fatal: the host retains its last-known (or synthetic) attrs.
 */
async function refreshHostAttrs(state: StackState, deps: ReconcileDeps): Promise<void> {
  if (!deps.inventoryClient) return;
  await Promise.all(
    state.hosts
      .filter((h) => !h.unallocated) // has a real device id (rentalId or allocated)
      .map(async (h) => {
        const attrs = await deps.inventoryClient!.fetchDevice(h.id);
        if (!attrs) return;
        for (const [k, v] of Object.entries(attrs) as [keyof typeof attrs, string][]) {
          if (v !== undefined) (h.attrs as Record<string, string>)[k] = v;
        }
        deps.logger.debug('refreshed host attrs from inventory', {
          stack: state.spec.metadata.name,
          host: h.id,
        });
      }),
  );
}

/** One reconcile wave over a single Stack. */
export async function reconcileWave(state: StackState, deps: ReconcileDeps): Promise<void> {
  const { logger, clock } = deps;
  state.lastReconciledAt = clock.now();

  // Refresh real device topology for bound hosts before computing steps.
  await refreshHostAttrs(state, deps);

  if (state.spec.spec.paused) {
    state.phase = 'Paused';
    return;
  }
  if (state.phase === 'Removing') return; // teardown owns this lifecycle

  reconcileClaims(state, deps);
  const activeClaims = new Set([...state.claims.values()].filter((c) => c.active).map((c) => c.reference));

  // Collect every eligible slice across all currently-ready roles, then dispatch
  // the wave concurrently — the brain slices, the hands run.
  const slices: { instance: StepInstanceState; dispatch: StepDispatch; step: Step }[] = [];

  for (const roleName of state.roleOrder) {
    const role = state.spec.spec.roles[roleName];
    if (!roleReady(state, roleName)) continue;

    role.steps.forEach((step, index) => {
      const targets = targetsForStep(state, roleName, step);
      // A step may dispatch only after every earlier step in the role has
      // settled (Succeeded/Skipped) across all of its targets.
      const gated = earlierStepsSettled(state, roleName, role, index);
      for (const target of targets) {
        const instance = ensureInstance(state, roleName, step.name, target.targetId, clock.now());
        if (!gated) {
          if (instance.status === 'Pending') instance.blockedReason = undefined;
          continue;
        }
        if (!needsDispatch(instance, step, deps.options)) {
          settleSkipped(instance, step);
          continue;
        }
        const built = buildDispatch(state, roleName, step, target, activeClaims, deps);
        if (!built.dispatch) {
          instance.status = 'Blocked';
          instance.blockedReason = built.blockedReason;
          instance.lastUpdated = clock.now();
          continue;
        }
        instance.status = 'Running';
        instance.dispatchId = built.dispatch.dispatchId;
        instance.blockedReason = undefined;
        instance.lastUpdated = clock.now();
        slices.push({ instance, dispatch: built.dispatch, step });
      }
    });
  }

  if (slices.length > 0) {
    logger.debug(`dispatching wave`, { stack: state.spec.metadata.name, slices: slices.length });
    await Promise.all(
      slices.map(async ({ instance, dispatch, step }) => {
        try {
          const result = await deps.dispatcher.dispatch(dispatch);
          applyResult(state, instance, step, dispatch, result, deps);
        } catch (err) {
          instance.status = 'Failed';
          instance.retries += 1;
          instance.blockedReason = (err as Error).message;
          instance.lastUpdated = clock.now();
          deps.logger.error(`dispatch threw`, { step: dispatch.step, role: dispatch.role, err: String(err) });
        }
      }),
    );
  }

  recomputePhases(state, deps);
}

/** Loop waves until the Stack is Fulfilled/Degraded or the wave cap is hit. */
export async function reconcileToConvergence(state: StackState, deps: ReconcileDeps): Promise<void> {
  for (let wave = 0; wave < deps.options.maxWaves; wave++) {
    const before = snapshot(state);
    await reconcileWave(state, deps);
    if (state.phase === 'Fulfilled' || state.phase === 'Degraded' || state.phase === 'Paused') return;
    if (snapshot(state) === before) {
      // No progress and not terminal — blocked on something external (e.g. a
      // claim that never goes Active, or an agent stuck in exit 75).
      return;
    }
  }
}

// --- claims ------------------------------------------------------------------

function reconcileClaims(state: StackState, deps: ReconcileDeps): void {
  for (const claim of state.claims.values()) {
    if (claim.active) continue;
    // Stack-provided (provision:false): Active once a real provider has
    // published a capability of this kind. This is the production path and needs
    // no sim flag — the consumer simply waits for the provider to reconcile.
    if (!claim.provision && deps.capabilities?.(claim.kind)) {
      claim.active = true;
      deps.logger.info(`claim satisfied by published capability`, {
        stack: state.spec.metadata.name,
        reference: claim.reference,
        kind: claim.kind,
      });
      continue;
    }
    // Broker-provisioned (provision:true): the stack submitted the claim to the
    // data-center broker and now waits for Active. In production, the broker calls
    // back (activateClaim on the engine) which sets provisionClaimResolver to
    // return true for the now-active claim. Gate here: do NOT dispatch dependent
    // steps until the broker confirms Active.
    const uid = state.spec.metadata.uid ?? state.spec.metadata.name;
    if (claim.provision && deps.provisionClaimResolver?.(uid, claim.reference, claim.kind)) {
      claim.active = true;
      deps.logger.info(`provision claim activated by broker`, {
        stack: state.spec.metadata.name,
        reference: claim.reference,
        kind: claim.kind,
      });
      continue;
    }
    // Sim fallback: autoProvisionClaims flips provision:true claims Active
    // immediately (with placeholder surface values) — used in dev/standalone mode
    // where the data-center broker is not present.
    if (deps.options.autoProvisionClaims) {
      claim.active = true;
      deps.logger.debug(`claim auto-provisioned (sim)`, {
        stack: state.spec.metadata.name,
        reference: claim.reference,
      });
    }
  }
}

// --- per-step machinery ------------------------------------------------------

interface StepTarget {
  /** State key target: hostId for PER_HOST, "@role" for PER_ROLE. */
  targetId: string;
  /** The host the slice actually runs on. */
  host: HostInstance;
  scope: Scope;
}

function targetsForStep(state: StackState, roleName: string, step: Step): StepTarget[] {
  const scope = scopeOf(step.executor);
  if (scope === 'PER_ROLE') {
    const roleState = state.roles.get(roleName)!;
    const control = electControlHost(state.hosts, roleName, roleState.controlHostId);
    if (!control) return [];
    roleState.controlHostId = control.id; // sticky election
    return [{ targetId: roleTarget(roleName), host: control, scope }];
  }
  return instancesForRole(state.hosts, roleName).map((host) => ({ targetId: host.id, host, scope }));
}

function ensureInstance(state: StackState, role: string, step: string, target: string, now: number): StepInstanceState {
  const key = stepInstanceKey(role, step, target);
  let instance = state.steps.get(key);
  if (!instance) {
    instance = { role, step, target, status: 'Pending', completedOnce: false, retries: 0, lastUpdated: now };
    state.steps.set(key, instance);
  }
  return instance;
}

function needsDispatch(instance: StepInstanceState, step: Step, opts: ReconcileOptions): boolean {
  if (instance.status === 'Degraded') return false; // halt — operator must intervene
  if (step.idempotent === false) {
    // Run once; re-run only on explicit upgrade (or image change, surfaced via upgraded).
    return !instance.completedOnce || step.upgraded === true;
  }
  // idempotent (default): always re-runnable; re-affirm succeeded ones only in steady state.
  if (instance.status === 'Succeeded') return opts.reaffirmIdempotent;
  return true;
}

function settleSkipped(instance: StepInstanceState, step: Step): void {
  // A completed-once non-idempotent step that isn't being re-dispatched is Skipped.
  if (step.idempotent === false && instance.completedOnce && step.upgraded !== true) {
    if (instance.status !== 'Succeeded') instance.status = 'Skipped';
  }
}

function buildDispatch(
  state: StackState,
  roleName: string,
  step: Step,
  target: StepTarget,
  activeClaims: Set<string>,
  deps: ReconcileDeps,
): { dispatch?: StepDispatch; blockedReason?: string } {
  const ctx: ResolveContext = {
    stack: state.spec,
    outputs: state.outputs,
    activeClaims,
    capabilities: deps.capabilities,
    hosts: state.hosts,
    role: roleName,
    host: target.host,
    scope: target.scope,
  };
  const resolved = resolveStepInputs(step.inputs, ctx);
  if (resolved.blockedReason) return { blockedReason: resolved.blockedReason };

  const outputs: OutputSpec[] = (step.outputs ?? []).map((o) => ({ name: o.name, path: o.path }));
  const dispatch: StepDispatch = {
    dispatchId: `${state.spec.metadata.name}-${roleName}-${step.name}-${target.targetId}-${state.dispatchSeq++}`,
    stack: state.spec.metadata.name,
    role: roleName,
    step: step.name,
    executor: step.executor,
    scope: target.scope,
    image: step.image ?? '',
    command: step.command ?? '',
    path: step.path ?? '',
    stackImage: state.spec.metadata.image ?? '',
    hostId: target.host.id,
    inputs: resolved.inputs,
    outputs,
    teardown: false,
    context: {
      BROKKR_STACK_NAME: state.spec.metadata.name,
      // Upgrade nonce the agent reads to cancel in-flight steps of a prior version.
      BROKKR_STACK_VERSION: String(state.spec.metadata.version ?? 1),
      BROKKR_TENANT: state.spec.metadata.tenant,
      BROKKR_DATACENTER: state.spec.metadata.datacenter,
      BROKKR_ROLE: roleName,
      BROKKR_HOST_NAME: target.host.name,
      BROKKR_HOST_IP: target.host.attrs.ip,
      BROKKR_HOST_ID: target.host.id,
      // Run-once marker (idempotent:false): the agent journals these by stack
      // version and, after a restart, replays the recorded completion on the next
      // re-dispatch instead of re-running the side-effectful step. Default-idempotent
      // steps omit it (they are meant to re-run every cycle), matching needsDispatch.
      ...(step.idempotent === false ? { BROKKR_RUN_ONCE: '1' } : {}),
      // docker opt-in: full host access only when the step declares it (default
      // is a scoped, read-only-/host container on the agent side).
      ...(step.privileged ? { BROKKR_DOCKER_PRIVILEGED: '1' } : {}),
    },
  };
  void deps; // (reserved for future dispatch-time policy hooks)
  return { dispatch };
}

function applyResult(
  state: StackState,
  instance: StepInstanceState,
  step: Step,
  dispatch: StepDispatch,
  result: StepResult,
  deps: ReconcileDeps,
): void {
  const now = deps.clock.now();
  instance.lastUpdated = now;
  instance.exitCode = result.outcome === 'exited' ? result.exitCode : undefined;
  instance.logPointer = result.logPointer ?? instance.logPointer;

  if (result.outcome === 'setup_failed') {
    instance.status = 'Failed';
    instance.retries += 1;
    instance.blockedReason = 'setup failed (image pull/extract or toolchain prep)';
    return;
  }

  // Exit-code contract (AGENT.md).
  switch (result.exitCode) {
    case 0: {
      instance.status = 'Succeeded';
      instance.retries = 0;
      instance.blockedReason = undefined;
      if (step.idempotent === false) {
        instance.completedOnce = true;
        instance.completedImage = step.image;
      }
      // Route captured outputs into the transient wiring table, keyed by the
      // PRODUCING target (this instance's hostId, or "@role" for a per-role step)
      // so a per-host step on N hosts records N distinct values rather than one
      // host clobbering the rest. The input resolver picks the right one per
      // consumer scope (same-host for per-host, full inventory for per-role).
      for (const [name, content] of Object.entries(result.outputs)) {
        state.outputs.set(outputKey(dispatch.role, dispatch.step, name, instance.target), content);
      }
      break;
    }
    case 75:
      instance.status = 'Running'; // in progress — re-dispatch next cycle
      break;
    case 255:
      instance.status = 'Degraded';
      deps.logger.warn(`step degraded (exit 255)`, { role: dispatch.role, step: dispatch.step });
      break;
    default:
      instance.status = 'Failed';
      instance.retries += 1;
      break;
  }
}

// --- ordering / readiness ----------------------------------------------------

function roleReady(state: StackState, roleName: string): boolean {
  const role = state.spec.spec.roles[roleName];
  return (role.dependsOn ?? []).every((dep) => state.roles.get(dep)?.phase === 'Fulfilled');
}

function earlierStepsSettled(state: StackState, roleName: string, role: Role, beforeIndex: number): boolean {
  for (let i = 0; i < beforeIndex; i++) {
    const step = role.steps[i];
    const targets = targetsForStep(state, roleName, step);
    for (const target of targets) {
      const inst = state.steps.get(stepInstanceKey(roleName, step.name, target.targetId));
      if (!inst || (inst.status !== 'Succeeded' && inst.status !== 'Skipped')) return false;
    }
  }
  return true;
}

// --- observer-mode status ingest ---------------------------------------------

/** One step-instance status as reported by an agent's advisory StatusReport. */
export interface ReportedStepStatus {
  role: string;
  step: string;
  target: string; // hostId (PER_HOST) or "@role" (PER_ROLE)
  status: string; // one of StepInstanceStatus; unknown values are ignored
  exitCode?: number;
  completedOnce?: boolean;
  version?: number;
}

const STEP_STATUSES = new Set<StepInstanceStatus>([
  'Pending',
  'Blocked',
  'Running',
  'Succeeded',
  'Failed',
  'Degraded',
  'Skipped',
]);

function isStepStatus(s: string): s is StepInstanceStatus {
  return (STEP_STATUSES as ReadonlySet<string>).has(s);
}

/**
 * Observer mode (pull architecture): apply agent-reported step statuses onto the
 * engine's read model, then roll phases up. The mesh owns execution + wiring; the
 * hub only reflects what the agents report (for the dashboard). Facts for unknown
 * step instances (not in this composition) or with unrecognized status strings are
 * ignored. No push-dispatch, no hub-side input gating.
 */
export function applyReportedStatuses(
  state: StackState,
  facts: readonly ReportedStepStatus[],
  deps: ReconcileDeps,
): void {
  const now = deps.clock.now();
  for (const f of facts) {
    if (!isStepStatus(f.status)) continue;
    // Observer mode runs no reconcileWave, so step instances are never created by
    // dispatch planning — a reported fact DEFINES its instance. create-or-update
    // (the mesh owns the real (role, step, target) space; the hub mirrors it).
    // Ignore facts for a role not in this composition.
    if (!state.spec.spec.roles[f.role]) continue;
    const inst = ensureInstance(state, f.role, f.step, f.target, now);
    inst.status = f.status;
    if (typeof f.exitCode === 'number') inst.exitCode = f.exitCode;
    if (typeof f.completedOnce === 'boolean') inst.completedOnce = f.completedOnce;
    inst.lastUpdated = now;
  }
  recomputePhases(state, deps);
}

// --- phase recomputation -----------------------------------------------------

function recomputePhases(state: StackState, deps: ReconcileDeps): void {
  let anyDegraded = false;
  for (const roleName of state.roleOrder) {
    const roleState = state.roles.get(roleName)!;
    const phase = computeRolePhase(state, roleName);
    roleState.phase = phase;
    if (phase === 'Degraded') anyDegraded = true;
  }

  const claimsActive = [...state.claims.values()].every((c) => c.active);
  const allFulfilled = state.roleOrder.every((r) => state.roles.get(r)!.phase === 'Fulfilled');
  // With a real fleet, a provisionCount slot still on a synthetic placeholder means
  // the machine it asked for was never checked out — so the stack is still
  // Reconciling (waiting on capacity), never Fulfilled. See ReconcileDeps.allocatorConfigured.
  const awaitingAllocation = (deps.allocatorConfigured ?? false) && state.hosts.some((h) => h.unallocated && h.slotKey);

  if (anyDegraded) {
    state.phase = 'Degraded';
  } else if (allFulfilled && claimsActive && !awaitingAllocation) {
    if (!state.converged) deps.logger.info(`stack fulfilled`, { stack: state.spec.metadata.name });
    state.phase = 'Fulfilled';
    state.converged = true;
    publishExports(state, deps);
  } else {
    state.phase = 'Reconciling';
  }
}

function computeRolePhase(state: StackState, roleName: string): RoleState['phase'] {
  const role = state.spec.spec.roles[roleName];
  if (!roleReady(state, roleName)) return 'Pending';

  let allDone = true;
  for (const step of role.steps) {
    for (const target of targetsForStep(state, roleName, step)) {
      const inst = state.steps.get(stepInstanceKey(roleName, step.name, target.targetId));
      if (!inst) return 'Reconciling';
      if (inst.status === 'Degraded') return 'Degraded';
      if (inst.status !== 'Succeeded' && inst.status !== 'Skipped') allDone = false;
    }
  }
  return allDone ? 'Fulfilled' : 'Reconciling';
}

function publishExports(state: StackState, deps: ReconcileDeps): void {
  const published: Record<string, Record<string, string>> = {};
  const activeClaims = new Set([...state.claims.values()].filter((c) => c.active).map((c) => c.reference));
  for (const cap of state.spec.spec.capabilities ?? []) {
    const surfaces: Record<string, string> = {};
    const host = state.hosts[0];
    if (!host) break;
    for (const [surface, source] of Object.entries(cap.exports)) {
      const res = resolveStepInputs([{ name: surface, from: source }], {
        stack: state.spec,
        outputs: state.outputs,
        activeClaims,
        capabilities: deps.capabilities,
        hosts: state.hosts,
        role: '',
        host,
        scope: 'PER_HOST',
      });
      const value = res.inputs[0]?.value;
      if (typeof value === 'string') surfaces[surface] = value;
    }
    published[cap.name] = surfaces;
  }
  state.publishedExports = published;
  void deps;
}

// --- teardown ----------------------------------------------------------------

/**
 * Run teardown to completion: reverse role order, steps reversed within each
 * role (STACK-ARCHITECTURE.md, "Host Removal"). Exit 255 on any teardown
 * step is DegradedOnRemoval and halts disposition. Returns true when fully torn
 * down, false if it stalled on a degraded condition.
 */
export async function teardown(state: StackState, deps: ReconcileDeps): Promise<boolean> {
  state.phase = 'Removing';
  const activeClaims = new Set([...state.claims.values()].filter((c) => c.active).map((c) => c.reference));

  for (const roleName of [...state.roleOrder].reverse()) {
    const role = state.spec.spec.roles[roleName];
    const steps = [...(role.teardown ?? [])].reverse();
    for (const step of steps) {
      for (const target of targetsForStep(state, roleName, step)) {
        const built = buildDispatch(state, roleName, step, target, activeClaims, deps);
        if (!built.dispatch) continue; // optional input unresolved — proceed without it
        built.dispatch.teardown = true;
        let result: StepResult;
        try {
          result = await deps.dispatcher.dispatch(built.dispatch);
        } catch (err) {
          // No reachable agent for this host (e.g. it disconnected, or never
          // enrolled). Unlike reconcile there is no "next cycle" to retry into,
          // and an unreachable host is transient — NOT the permanent exit-255
          // DegradedOnRemoval gate — so removal must not be blocked. There is
          // nothing to clean up on a host we can't reach, so skip this step
          // best-effort and continue tearing down the rest.
          deps.logger.warn(`teardown skipped — host unreachable`, {
            stack: state.spec.metadata.name,
            role: roleName,
            step: step.name,
            target: target.targetId,
            err: (err as Error).message,
          });
          continue;
        }
        if (result.outcome === 'exited' && result.exitCode === 255) {
          deps.logger.warn(`teardown degraded (exit 255) — DegradedOnRemoval`, {
            stack: state.spec.metadata.name,
            role: roleName,
            step: step.name,
          });
          state.phase = 'Degraded';
          return false;
        }
      }
    }
  }
  return true;
}

// --- helpers -----------------------------------------------------------------

function snapshot(state: StackState): string {
  const parts: string[] = [state.phase];
  for (const [k, v] of [...state.steps.entries()].sort()) {
    parts.push(`${k}=${v.status}:${v.completedOnce ? 1 : 0}`);
  }
  for (const c of [...state.claims.values()]) parts.push(`${c.reference}=${c.active ? 1 : 0}`);
  return parts.join('|');
}
