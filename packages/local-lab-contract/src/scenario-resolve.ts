import { BASELINE_EXPR_CONTEXTS, renderTemplates } from './scenario-expr';
import type {
  ParamsDoc,
  ResolvedRun,
  ResolvedStep,
  ScenarioChildPhase,
  ScenarioManifest,
  ScenarioStep,
  StepsDoc,
} from './schemas/scenario';

export interface BundleDocs {
  manifest: ScenarioManifest;
  params: ParamsDoc;
  steps: StepsDoc;
}
type ResolvedRequest = NonNullable<ResolvedStep['request']>;
export type RouteResolver = (base: ResolvedRequest['base'], route: string) => ResolvedRequest;
export interface ResolveRunInput {
  runId: string;
  docs: BundleDocs;
  params: Record<string, unknown>;
  env: ResolvedRun['env'];
  anchors?: Record<string, string>;
  resolveRoute: RouteResolver;
}

export function applyParamDefaults(doc: ParamsDoc, given: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, prop] of Object.entries(doc.properties)) {
    if (given[name] !== undefined) out[name] = given[name];
    else if (prop.default !== undefined) out[name] = prop.default;
  }
  return out;
}

// the steps whose with.route names a contract route; the review prices every one of them
function apiBase(step: string): ResolvedRequest['base'] | null {
  if (step === 'hub.request') return 'hub';
  if (step === 'lab.request' || step === 'lab.poll') return 'lab';
  return null;
}

const STEP_PHASES: readonly ScenarioChildPhase[] = ['checks', 'steps', 'cleanup'];
const STEP_ID_PREFIX: Readonly<Record<ScenarioChildPhase, string>> = {
  checks: 'check',
  steps: 'step',
  cleanup: 'cleanup',
};

const stepIdAt = (phase: ScenarioChildPhase, step: Pick<ScenarioStep, 'id'>, index: number): string =>
  step.id ?? `${STEP_ID_PREFIX[phase]}${index + 1}`;

function resolveSteps(phase: ScenarioChildPhase, steps: ScenarioStep[], resolveRoute: RouteResolver): ResolvedStep[] {
  return steps.map((s, i) => {
    const id = stepIdAt(phase, s, i);
    const base = apiBase(s.step);
    if (base === null) return { ...s, id };
    const route = s.with.route;
    if (typeof route !== 'string' || route.includes('${{'))
      throw new Error(`${id}: ${s.step} needs a literal with.route (a contract route id)`);
    return { ...s, id, request: resolveRoute(base, route) };
  });
}

// one namespace across the phases, because the engine keys step outputs and case titles by id
export function duplicateStepIdMessage(doc: Pick<StepsDoc, ScenarioChildPhase>): string | null {
  const seen = new Map<string, string>();
  for (const phase of STEP_PHASES) {
    for (const [i, s] of doc[phase].entries()) {
      const id = stepIdAt(phase, s, i);
      const at = `${phase}[${i}]`;
      const first = seen.get(id);
      if (first !== undefined) return `step id '${id}' is used by both ${first} and ${at}`;
      seen.set(id, at);
    }
  }
  return null;
}

export function resolveRun(input: ResolveRunInput): ResolvedRun {
  // static bundle errors surface before any template evaluation that depends on the params
  const checks = resolveSteps('checks', input.docs.steps.checks, input.resolveRoute);
  const steps = resolveSteps('steps', input.docs.steps.steps, input.resolveRoute);
  const cleanup = resolveSteps('cleanup', input.docs.steps.cleanup, input.resolveRoute);
  const duplicate = duplicateStepIdMessage(input.docs.steps);
  if (duplicate !== null) throw new Error(duplicate);
  const values = { params: input.params, env: input.env };
  const select = renderTemplates(input.docs.steps.target.select, values, BASELINE_EXPR_CONTEXTS);
  if (select !== 'inventory' && select !== 'any')
    throw new Error(`target.select resolved to '${String(select)}', not inventory or any`);
  const nodeParam = input.docs.steps.target.nodeParam;
  const node = nodeParam === undefined ? undefined : input.params[nodeParam];
  if (node !== undefined && node !== null && (typeof node !== 'number' || !Number.isInteger(node) || node < 0))
    throw new Error(`parameter '${nodeParam}' must be a fleet node index`);
  return {
    runId: input.runId,
    bundleId: input.docs.manifest.id,
    bundleVersion: input.docs.manifest.version,
    params: input.params,
    env: input.env,
    anchors: input.anchors ?? {},
    target: { select, node: typeof node === 'number' ? node : null },
    checks,
    steps,
    cleanup,
  };
}
