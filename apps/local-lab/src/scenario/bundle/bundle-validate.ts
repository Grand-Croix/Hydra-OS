import Ajv2020 from 'ajv/dist/2020';
import { z } from 'zod';

import { getErrorMessage, isRecord } from '@repo/utils';
import {
  BASELINE_EXPR_CONTEXTS,
  BASELINE_LAYER_ORDER,
  BASELINE_LAYER_TAKES_PARAMS,
  type BaselineLayerId,
  checkCondition,
  checkExpressions,
  type ConfigTreeEntry,
  findExpressions,
  PromotableLayerSchema,
  type ScenarioRequires,
  type ScenarioStep,
  STEP_EXPR_CONTEXTS,
  type StepSpec,
} from '../../contract';
import { BASELINE_LAYER_DOCS } from '../layers/layer-classes';
import { paramsValidator } from '../params/params';
import { assertApiVersion, type Bundle, deriveRequires } from './bundle-codec';

export interface ValidateContext {
  stepSpecs: readonly StepSpec[];
  knob(path: string): ConfigTreeEntry | undefined;
  /** With `method`, true only when the route also takes that method. */
  routeExists(base: 'hub' | 'lab', route: string, method?: 'GET'): boolean;
  commit: string;
}

/** Bound in `ScenarioModule`; the library validates every import against the live catalog through it. */
export interface ValidateContextSource {
  get(): ValidateContext;
}
export const BUNDLE_VALIDATE_CONTEXT = Symbol('BUNDLE_VALIDATE_CONTEXT');

export interface ValidationReport {
  errors: string[];
  warnings: string[];
  requires: ScenarioRequires;
}

// step with-schemas only: the params instance fills defaults in place and knows the x- keywords
export const bundleAjv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true });

const PARAM_LAYERS = PromotableLayerSchema.options.join(', ');

// kept in step with the contract's private apiBase (scenario-resolve.ts); lab.poll re-reads, so GET only
const ROUTE_STEPS = new Map<string, { base: 'hub' | 'lab'; method?: 'GET' }>([
  ['hub.request', { base: 'hub' }],
  ['lab.request', { base: 'lab' }],
  ['lab.poll', { base: 'lab', method: 'GET' }],
]);

function checkStep(
  s: ScenarioStep,
  at: string,
  specs: Map<string, StepSpec>,
  ctx: ValidateContext,
  errors: string[],
): void {
  const spec = specs.get(s.step);
  if (!spec) {
    errors.push(`missing step kind '${s.step}'`);
    return;
  }
  const problems = [
    ...checkExpressions(s.with, STEP_EXPR_CONTEXTS, `${at}.with`),
    ...(s.when === undefined ? [] : checkCondition(s.when, STEP_EXPR_CONTEXTS, `${at}.when`)),
    ...(s.that === undefined ? [] : checkCondition(s.that, STEP_EXPR_CONTEXTS, `${at}.that`)),
  ];
  for (const p of problems) errors.push(`steps.yaml ${p.path}: ${p.message}`);
  if (findExpressions(s.with).length === 0) {
    const validate = bundleAjv.compile(spec.withSchema);
    if (!validate(s.with))
      for (const e of validate.errors ?? [])
        errors.push(`${at} ${s.step}: with${e.instancePath} ${e.message ?? 'is invalid'} (${e.keyword})`);
  }
  const call = ROUTE_STEPS.get(s.step);
  const route = s.with.route;
  if (call === undefined || typeof route !== 'string') return;
  if (!ctx.routeExists(call.base, route)) errors.push(`unknown ${call.base} route '${route}'`);
  else if (call.method !== undefined && !ctx.routeExists(call.base, route, call.method))
    errors.push(`${at} ${s.step} repeats ${call.method} routes only; ${call.base} route '${route}' is not one`);
}

type IssuePath = readonly (string | number)[];

const valueAt = (doc: unknown, path: IssuePath): unknown =>
  path.reduce<unknown>(
    (node, key) => (Array.isArray(node) ? node[Number(key)] : isRecord(node) ? node[String(key)] : undefined),
    doc,
  );

const pathText = (path: IssuePath): string =>
  path.reduce<string>((at, key) => (typeof key === 'number' ? `${at}[${key}]` : `${at}.${key}`), '$');

const holdsTemplate = (value: unknown): boolean => typeof value === 'string' && findExpressions(value).length > 0;

function unwrapped(schema: z.ZodTypeAny): z.ZodTypeAny {
  let node = schema;
  while (node instanceof z.ZodEffects || node instanceof z.ZodOptional || node instanceof z.ZodNullable)
    node = node instanceof z.ZodEffects ? node.innerType() : node.unwrap();
  return node;
}

function childSchema(schema: z.ZodTypeAny | undefined, key: string | number): z.ZodTypeAny | undefined {
  const node = schema && unwrapped(schema);
  if (node instanceof z.ZodObject) return node.shape[String(key)];
  if (node instanceof z.ZodRecord) return node.valueSchema;
  if (node instanceof z.ZodArray) return node.element;
  return undefined;
}

// zod puts a record key's issue at the path of the key's value
function refusesKey(schema: z.ZodTypeAny, path: IssuePath): boolean {
  const key = path.at(-1);
  const parent = path.slice(0, -1).reduce<z.ZodTypeAny | undefined>(childSchema, schema);
  const record = parent && unwrapped(parent);
  return key !== undefined && record instanceof z.ZodRecord && !record.keySchema.safeParse(String(key)).success;
}

function layerDocErrors(layer: BaselineLayerId, bundle: Bundle): string[] {
  const entry = BASELINE_LAYER_DOCS[layer];
  const doc = bundle.baseline[layer];
  if (entry.schema === null || (doc === undefined && !bundle.manifest.baseline.layers.includes(layer))) return [];
  try {
    assertApiVersion(doc, entry.kind);
  } catch (error) {
    return [`baseline ${layer}: ${getErrorMessage(error)}`];
  }
  const parsed = entry.schema.safeParse(doc);
  if (parsed.success) return [];
  // a string holding a template is known only once rendered, so its parse waits for plan time; keys never render
  const decided = (path: IssuePath, code: string) =>
    !BASELINE_LAYER_TAKES_PARAMS[layer] ||
    code === 'unrecognized_keys' ||
    !holdsTemplate(valueAt(doc, path)) ||
    refusesKey(entry.schema, path);
  return parsed.error.issues
    .filter((issue) => decided(issue.path, issue.code))
    .map((issue) => `baseline ${layer} ${pathText(issue.path)}: ${issue.message}`);
}

export function validateBundle(bundle: Bundle, ctx: ValidateContext): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { manifest, params, steps } = bundle;
  const specs = new Map(ctx.stepSpecs.map((s) => [s.id, s]));
  const sections = [
    ['checks', steps.checks],
    ['steps', steps.steps],
    ['cleanup', steps.cleanup],
  ] as const;
  for (const [name, list] of sections) list.forEach((s, i) => checkStep(s, `$.${name}[${i}]`, specs, ctx, errors));
  for (const p of checkExpressions(steps.target ?? {}, BASELINE_EXPR_CONTEXTS, '$.target'))
    errors.push(`steps.yaml ${p.path}: ${p.message}`);
  try {
    paramsValidator(params);
  } catch (error) {
    errors.push(`params.schema.json: ${getErrorMessage(error)}`);
  }
  params['x-rules'].forEach((rule, i) => {
    for (const p of checkExpressions(`\${{ ${rule.expr} }}`, BASELINE_EXPR_CONTEXTS, `$.x-rules[${i}]`))
      errors.push(`params.schema.json ${p.path}: ${p.message}`);
  });
  for (const layer of BASELINE_LAYER_ORDER) {
    if (BASELINE_LAYER_TAKES_PARAMS[layer])
      for (const p of checkExpressions(bundle.baseline[layer], BASELINE_EXPR_CONTEXTS, `$`))
        errors.push(`baseline ${layer} ${p.path}: ${p.message}`);
    else if (findExpressions(bundle.baseline[layer]).length > 0)
      errors.push(`baseline ${layer} holds an expression; only ${PARAM_LAYERS} take parameters`);
    errors.push(...layerDocErrors(layer, bundle));
  }
  const requires = deriveRequires(bundle);
  for (const path of requires.knobPaths) {
    const knob = ctx.knob(path);
    if (knob === undefined) errors.push(`missing knob path '${path}'`);
    else if (knob.secret) errors.push(`knob path '${path}' is a secret, which a bundle cannot carry`);
    else if (knob.portable === false) errors.push(`knob path '${path}' is slot- or host-specific`);
  }
  if (manifest.authoredOn.commit !== ctx.commit)
    warnings.push(`authored on ${manifest.authoredOn.commit}; this checkout is ${ctx.commit}`);
  if (manifest.disabledReason) warnings.push(`disabled: ${manifest.disabledReason}`);
  return { errors, warnings, requires };
}
