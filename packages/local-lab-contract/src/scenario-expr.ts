import { Environment } from '@marcbachmann/cel-js';
import { getErrorMessage, isRecord } from '@repo/utils';

export const EXPR_CONTEXTS = ['params', 'steps', 'baseline', 'env', 'body', 'now'] as const;
export type ExprContext = (typeof EXPR_CONTEXTS)[number];
export const STEP_EXPR_CONTEXTS: readonly ExprContext[] = ['params', 'steps', 'baseline', 'env'];
export const BASELINE_EXPR_CONTEXTS: readonly ExprContext[] = ['params', 'env'];
/** A `lab.poll` predicate also sees the response `body` and `now`, epoch milliseconds. */
export const POLL_EXPR_CONTEXTS: readonly ExprContext[] = [...STEP_EXPR_CONTEXTS, 'body', 'now'];

const CONTEXT_TYPES: Record<ExprContext, string> = {
  params: 'map',
  steps: 'map',
  baseline: 'map',
  env: 'map',
  body: 'dyn',
  now: 'int',
};

export interface ExprLocation {
  path: string;
  expr: string;
}
export interface ExprProblem extends ExprLocation {
  message: string;
}
export type ExprValues = Partial<Record<ExprContext, unknown>>;

const TEMPLATE = /\$\{\{([\s\S]*?)\}\}/g;

const environments = new Map<string, Environment>();

function environmentFor(contexts: readonly ExprContext[]): Environment {
  const key = [...contexts].sort().join(',');
  const cached = environments.get(key);
  if (cached) return cached;
  const env = new Environment({ unlistedVariablesAreDyn: false });
  for (const name of contexts) env.registerVariable(name, CONTEXT_TYPES[name]);
  environments.set(key, env);
  return env;
}

export function findExpressions(value: unknown, path = '$'): ExprLocation[] {
  if (typeof value === 'string') return [...value.matchAll(TEMPLATE)].map((m) => ({ path, expr: (m[1] ?? '').trim() }));
  if (Array.isArray(value)) return value.flatMap((item, i) => findExpressions(item, `${path}[${i}]`));
  if (isRecord(value)) return Object.entries(value).flatMap(([k, v]) => findExpressions(v, `${path}.${k}`));
  return [];
}

function checkOne(loc: ExprLocation, env: Environment): ExprProblem[] {
  try {
    const result = env.check(loc.expr);
    return result.valid ? [] : [{ ...loc, message: result.error?.message ?? 'invalid expression' }];
  } catch (error) {
    return [{ ...loc, message: getErrorMessage(error) }];
  }
}

export function checkExpressions(value: unknown, contexts: readonly ExprContext[], path = '$'): ExprProblem[] {
  const env = environmentFor(contexts);
  return findExpressions(value, path).flatMap((loc) => checkOne(loc, env));
}

// the static counterpart of `evaluateCondition`: a bare expression, or one template that fills the string
export function checkCondition(expr: string, contexts: readonly ExprContext[], path = '$'): ExprProblem[] {
  const text = expr.trim();
  if (findExpressions(text).length === 0) return checkOne({ path, expr: text }, environmentFor(contexts));
  if (wholeExpression(text) === null)
    return [{ path, expr: text, message: 'a condition of more than one template renders as text, not a boolean' }];
  return checkExpressions(text, contexts, path);
}

function toCel(value: unknown): unknown {
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  if (Array.isArray(value)) return value.map(toCel);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toCel(v)]));
  return value;
}

function fromCel(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (Array.isArray(value)) return value.map(fromCel);
  if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [String(k), fromCel(v)]));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromCel(v)]));
  return value;
}

function evaluate(expr: string, values: ExprValues, contexts: readonly ExprContext[]): unknown {
  const env = environmentFor(contexts);
  const ctx = Object.fromEntries(contexts.map((name) => [name, toCel(values[name] ?? {})]));
  return fromCel(env.evaluate(expr, ctx));
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function wholeExpression(value: string): string | null {
  const matches = [...value.matchAll(TEMPLATE)];
  const only = matches.length === 1 ? matches[0] : undefined;
  if (only === undefined || only[0] !== value) return null;
  return (only[1] ?? '').trim();
}

export function renderTemplates(value: unknown, values: ExprValues, contexts: readonly ExprContext[]): unknown {
  if (typeof value === 'string') {
    const whole = wholeExpression(value);
    if (whole !== null) return evaluate(whole, values, contexts);
    return value.replace(TEMPLATE, (_m, expr: string) => asText(evaluate(expr.trim(), values, contexts)));
  }
  if (Array.isArray(value)) return value.map((item) => renderTemplates(item, values, contexts));
  if (isRecord(value))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renderTemplates(v, values, contexts)]));
  return value;
}

export function evaluateCondition(expr: string, values: ExprValues, contexts: readonly ExprContext[]): boolean {
  const text = expr.trim();
  const result =
    findExpressions(text).length > 0 ? renderTemplates(text, values, contexts) : evaluate(text, values, contexts);
  if (typeof result !== 'boolean') throw new Error(`condition '${expr}' returned ${typeof result}, not a boolean`);
  return result;
}
