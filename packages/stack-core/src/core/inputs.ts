// InputSource resolution — "resolve every InputSource; route step outputs into
// downstream steps". Turns a declared InputSource into a wire-ready
// ResolvedInput, or reports that it is not yet resolvable (blocked) so the
// reconciler can leave the step Pending/Blocked this cycle.
//
// Scope decides CONTENT, not format (AGENT.md, "Input delivery"): a per-host
// executor gets the value for the host running the step; a per-role executor
// gets the full-inventory array, one entry per host in the role. The agent
// renders whichever form into all three on-host representations.

import type { ResolvedInput, Scope, TopologyEntry } from './ports.js';
import { scopeOf, surfaceName, type InputSource, type Stack } from './schema.js';
import { outputsFor, roleTarget } from './state.js';
import { instancesForRole, type HostInstance } from './topology.js';

/**
 * Looks up the published surfaces of a capability of `kind` provided by ANY
 * admitted stack (the engine closes over all stacks). Undefined when
 * no stack has published that capability yet. This is how a consumer's
 * `required` input reaches a provider stack's real exported values.
 */
export type CapabilityResolver = (kind: string) => Record<string, string> | undefined;

export interface ResolveContext {
  stack: Stack;
  /** Transient routed outputs available this cycle. */
  outputs: Map<string, string>;
  /** Active claim references (only Active claims resolve `required` sources). */
  activeClaims: Set<string>;
  /** Published capabilities across all stacks (stack-provided claims). */
  capabilities?: CapabilityResolver;
  /** All host instances of the stack. */
  hosts: HostInstance[];
  /** The role the consuming step belongs to. */
  role: string;
  /** The host the step runs on (PER_HOST), or the elected control host (PER_ROLE). */
  host: HostInstance;
  scope: Scope;
}

export type Resolution = { ok: true; value: string | TopologyEntry[]; secret: boolean } | { ok: false; reason: string };

/** Resolve one InputSource against the current cycle's context. */
export function resolveSource(source: InputSource, ctx: ResolveContext): Resolution {
  switch (source.kind) {
    case 'literal':
      return { ok: true, value: source.value, secret: false };

    case 'variable': {
      const variable = (ctx.stack.spec.variables ?? []).find((v) => v.name === source.name);
      if (!variable) return { ok: false, reason: `variable "${source.name}" not found` };
      if (variable.value !== undefined) return { ok: true, value: variable.value, secret: false };
      if (variable.from) return resolveSource(variable.from, ctx); // dynamic variable → resolve its source
      return { ok: false, reason: `variable "${source.name}" has neither value nor from` };
    }

    case 'output':
      return resolveOutput(source, ctx);

    case 'required':
      return resolveRequired(source, ctx);

    case 'topology':
      return resolveTopology(source, ctx);
  }
}

/**
 * Resolve a `required` input against a stack-provided capability. The
 * claim's kind (from spec.requires[reference]) is matched to a published
 * capability of the same kind; `path` (`surface.<name>`) selects one of that
 * provider's exported surfaces. Falls back to a deterministic placeholder only
 * when the claim is Active but no real provider has published — i.e. the sim
 * path (autoProvisionClaims) or a data-center (provision:true) claim, which the
 * engine doesn't model. A claim that isn't Active yet blocks the step.
 */
function resolveRequired(source: Extract<InputSource, { kind: 'required' }>, ctx: ResolveContext): Resolution {
  if (!ctx.activeClaims.has(source.reference)) {
    return { ok: false, reason: `claim "${source.reference}" not yet Active` };
  }
  const req = (ctx.stack.spec.requires ?? []).find((r) => r.reference === source.reference);
  const surfaces = req && ctx.capabilities ? ctx.capabilities(req.kind) : undefined;
  if (surfaces) {
    const exportName = surfaceName(source.path);
    const value = surfaces[exportName];
    if (value !== undefined) return { ok: true, value, secret: true };
    return {
      ok: false,
      reason: `provider for claim "${source.reference}" has not published surface "${exportName}"`,
    };
  }
  // No real provider (sim auto-provisioned, or out-of-scope data-center claim):
  // deterministic placeholder so the wiring still resolves.
  return { ok: true, value: `claim:${source.reference}:${source.path}`, secret: true };
}

function resolveTopology(source: Extract<InputSource, { kind: 'topology' }>, ctx: ResolveContext): Resolution {
  if (ctx.scope === 'PER_ROLE') {
    // Full-inventory array: one entry per host in the role.
    const entries: TopologyEntry[] = instancesForRole(ctx.hosts, ctx.role).map((h) => ({
      rentalId: h.id,
      name: h.name,
      value: h.attrs[source.property] ?? '',
    }));
    return { ok: true, value: entries, secret: false };
  }
  // Per-host scalar for the host running the step.
  return { ok: true, value: ctx.host.attrs[source.property] ?? '', secret: false };
}

/**
 * Resolve a routed `output` source. Outputs are now recorded per producing
 * target (every host of a per-host producer captures its own value), so the
 * value the consumer wants depends on BOTH scopes:
 *
 *  - producer PER_ROLE → exactly one value (the elected control host); return it.
 *  - producer PER_HOST, consumer PER_ROLE → the full inventory: one entry per
 *    producing host (same array shape as a per-role topology input).
 *  - producer PER_HOST, consumer PER_HOST → this host's own value (deterministic),
 *    falling back to the sole value if there is exactly one, else blocking rather
 *    than silently picking an arbitrary host (the old last-writer-wins bug).
 *
 * Routed runtime-born values are treated as secret on the wire by default.
 */
function resolveOutput(source: Extract<InputSource, { kind: 'output' }>, ctx: ResolveContext): Resolution {
  const where = `${source.role}/${source.step}/${source.output}`;
  const produced = outputsFor(ctx.outputs, source.role, source.step, source.output);
  if (produced.length === 0) return { ok: false, reason: `output ${where} not yet produced` };

  const producerStep = ctx.stack.spec.roles[source.role]?.steps.find((s) => s.name === source.step);
  const producerScope: Scope = producerStep ? scopeOf(producerStep.executor) : 'PER_HOST';

  if (producerScope === 'PER_ROLE') {
    // One logical producer (keyed by "@role"); take it (fall back to whatever is present).
    const entry = produced.find((p) => p.target === roleTarget(source.role)) ?? produced[0];
    return { ok: true, value: entry.value, secret: true };
  }

  if (ctx.scope === 'PER_ROLE') {
    const entries: TopologyEntry[] = produced.map((p) => ({
      rentalId: p.target,
      name: ctx.hosts.find((h) => h.id === p.target)?.name ?? p.target,
      value: p.value,
    }));
    return { ok: true, value: entries, secret: true };
  }

  const mine = produced.find((p) => p.target === ctx.host.id);
  if (mine) return { ok: true, value: mine.value, secret: true };
  if (produced.length === 1) return { ok: true, value: produced[0].value, secret: true };
  return {
    ok: false,
    reason: `output ${where} was produced per-host on ${produced.length} hosts; host "${ctx.host.id}" has no own value to consume`,
  };
}

export interface ResolveInputsResult {
  inputs: ResolvedInput[];
  /** Set if a non-optional input could not be resolved. */
  blockedReason?: string;
}

/** Resolve all of a step's declared inputs, honoring `optional`. */
export function resolveStepInputs(
  declared: { name: string; from: InputSource; optional?: boolean }[] | undefined,
  ctx: ResolveContext,
): ResolveInputsResult {
  const inputs: ResolvedInput[] = [];
  for (const input of declared ?? []) {
    const res = resolveSource(input.from, ctx);
    if (!res.ok) {
      if (input.optional) continue; // omit rather than block
      return { inputs, blockedReason: `input "${input.name}": ${res.reason}` };
    }
    inputs.push({ name: input.name, value: res.value, secret: res.secret });
  }
  return { inputs };
}
