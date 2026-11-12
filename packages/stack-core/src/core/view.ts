// The graph endpoint read-model — "show me the live state machine" without
// reconstructing it from raw logs (STACK-ARCHITECTURE.md, "Observability").
// A read-only projection of reconcile state: the role dependency graph, the
// steps within each role with their idempotent/upgraded policy, and per-target
// status (dispatch_id, exit code, completed-once record + image digest, etc.).

import { scopeOf, type Stack, type Step } from './schema.js';
import { outputsFor, roleTarget, stepInstanceKey, type StackState, type StepInstanceState } from './state.js';

export interface StackSummary {
  /** Canonical server-assigned identity (UUID). */
  uid: string;
  name: string;
  tenant: string;
  datacenter: string;
  phase: StackState['phase'];
  converged: boolean;
  roles: number;
  hosts: number;
  admittedAt: number;
  lastReconciledAt?: number;
}

export interface StepTargetView {
  target: string;
  status: StepInstanceState['status'];
  dispatchId?: string;
  exitCode?: number;
  completedOnce: boolean;
  completedImage?: string;
  blockedReason?: string;
  retries: number;
  logPointer?: string;
}

export interface StepView {
  name: string;
  executor: Step['executor'];
  scope: 'PER_HOST' | 'PER_ROLE';
  image: string;
  idempotent: boolean;
  upgraded: boolean;
  inputs: {
    name: string;
    kind: string;
    optional: boolean;
    /** For kind === 'output': the producing (role, step, output) — drives the graph's data-flow edges. */
    source?: { role: string; step: string; output: string };
  }[];
  outputs: { name: string; path: string }[];
  targets: StepTargetView[];
}

export interface RoleView {
  name: string;
  phase: string;
  dependsOn: string[];
  controlHostId?: string;
  steps: StepView[];
  hasTeardown: boolean;
  lifecycleEvents: string[];
}

export interface ClaimView {
  reference: string;
  kind: string;
  provision: boolean;
  active: boolean;
}

export interface OutputView {
  role: string;
  step: string;
  name: string;
  /** UI hint: mask the value behind a reveal toggle (from the step output's `sensitive`). */
  sensitive: boolean;
  /** Captured value(s) — one entry per producing target (PER_HOST → one per host). Empty until produced. */
  values: { target: string; value: string }[];
}

export interface StackGraph {
  /** Canonical server-assigned identity (UUID). */
  uid: string;
  name: string;
  /** The image ref this unit was admitted from (oci://…/dir://…); base for tag-only upgrades. */
  image?: string;
  phase: StackState['phase'];
  converged: boolean;
  roleOrder: string[];
  claims: ClaimView[];
  roles: RoleView[];
  /** Captured step outputs (endpoints, credentials, …) keyed by role/step/name. */
  outputs: OutputView[];
  hosts: {
    id: string;
    name: string;
    roles: string[];
    provisioned: boolean;
    image: string;
    profile?: string;
    sshKeyIds: string[];
    sshKeys: string[];
    /** A provisionCount slot still awaiting a machine from the fleet allocator. */
    unallocated: boolean;
    /** A provisionCount slot bound to a real fleet machine by the allocator. */
    allocated: boolean;
  }[];
  publishedExports: Record<string, Record<string, string>>;
  lastReconciledAt?: number;
}

export function summarize(state: StackState): StackSummary {
  return {
    uid: state.spec.metadata.uid ?? state.spec.metadata.name,
    name: state.spec.metadata.name,
    tenant: state.spec.metadata.tenant,
    datacenter: state.spec.metadata.datacenter,
    phase: state.phase,
    converged: state.converged,
    roles: state.roleOrder.length,
    hosts: state.hosts.length,
    admittedAt: state.admittedAt,
    lastReconciledAt: state.lastReconciledAt,
  };
}

export function buildGraph(state: StackState): StackGraph {
  const stack: Stack = state.spec;
  const roles: RoleView[] = state.roleOrder.map((roleName) => {
    const role = stack.spec.roles[roleName];
    const roleState = state.roles.get(roleName)!;
    const steps: StepView[] = role.steps.map((step) => buildStepView(state, roleName, step));
    return {
      name: roleName,
      phase: roleState.phase,
      dependsOn: role.dependsOn ?? [],
      controlHostId: roleState.controlHostId,
      steps,
      hasTeardown: (role.teardown?.length ?? 0) > 0,
      lifecycleEvents: role.lifecycle ? Object.keys(role.lifecycle) : [],
    };
  });

  // Project captured step outputs (declared in the spec, valued from the live
  // wiring table) so the UI can show endpoints + credentials. Declared outputs
  // with no value yet are included with an empty `values` (shown as pending).
  const outputs: OutputView[] = [];
  for (const roleName of state.roleOrder) {
    for (const step of stack.spec.roles[roleName].steps) {
      for (const out of step.outputs ?? []) {
        outputs.push({
          role: roleName,
          step: step.name,
          name: out.name,
          sensitive: out.sensitive ?? false,
          values: outputsFor(state.outputs, roleName, step.name, out.name),
        });
      }
    }
  }

  return {
    uid: stack.metadata.uid ?? stack.metadata.name,
    name: stack.metadata.name,
    image: stack.metadata.image,
    phase: state.phase,
    converged: state.converged,
    roleOrder: state.roleOrder,
    claims: [...state.claims.values()].map((c) => ({
      reference: c.reference,
      kind: c.kind,
      provision: c.provision,
      active: c.active,
    })),
    roles,
    outputs,
    hosts: state.hosts.map((h) => ({
      id: h.id,
      name: h.name,
      roles: h.roles,
      provisioned: h.provisioned,
      image: h.image,
      profile: h.profile,
      sshKeyIds: h.sshKeyIds,
      sshKeys: h.sshKeys,
      unallocated: h.unallocated ?? false,
      allocated: h.slotKey !== undefined && !h.unallocated,
    })),
    publishedExports: state.publishedExports,
    lastReconciledAt: state.lastReconciledAt,
  };
}

function buildStepView(state: StackState, roleName: string, step: Step): StepView {
  const scope = scopeOf(step.executor);
  const members = state.hosts.filter((h) => h.roles.includes(roleName));
  // Targets must mirror what the reconciler actually dispatches: a PER_ROLE step
  // has a single elected-control-host target, but only when the role has hosts
  // (no hosts → nothing runs → no phantom target).
  const targetIds =
    scope === 'PER_ROLE' ? (members.length > 0 ? [roleTarget(roleName)] : []) : members.map((h) => h.id);

  const targets: StepTargetView[] = targetIds.map((target) => {
    const inst = state.steps.get(stepInstanceKey(roleName, step.name, target));
    return {
      target,
      status: inst?.status ?? 'Pending',
      dispatchId: inst?.dispatchId,
      exitCode: inst?.exitCode,
      completedOnce: inst?.completedOnce ?? false,
      completedImage: inst?.completedImage,
      blockedReason: inst?.blockedReason,
      retries: inst?.retries ?? 0,
      logPointer: inst?.logPointer,
    };
  });

  return {
    name: step.name,
    executor: step.executor,
    scope,
    image: step.image ?? (step.path ? `path:${step.path}` : 'inline'),
    idempotent: step.idempotent !== false,
    upgraded: step.upgraded === true,
    inputs: (step.inputs ?? []).map((i) => ({
      name: i.name,
      kind: i.from.kind,
      optional: i.optional === true,
      source: i.from.kind === 'output' ? { role: i.from.role, step: i.from.step, output: i.from.output } : undefined,
    })),
    outputs: (step.outputs ?? []).map((o) => ({ name: o.name, path: o.path })),
    targets,
  };
}
