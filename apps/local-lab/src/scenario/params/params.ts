import { BadRequestException } from '@nestjs/common';
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020';

import { getErrorMessage } from '@repo/utils';
import { BASELINE_EXPR_CONTEXTS, evaluateCondition, type ParamsDoc, type ResolvedRun } from '../../contract';

export interface ParamProblem {
  path: string;
  message: string;
}

export class ParamsInvalid extends BadRequestException {
  constructor(readonly problems: ParamProblem[]) {
    super(`invalid parameters: ${problems.map((p) => `${p.path} ${p.message}`).join('; ')}`);
  }
}

const ajv = new Ajv2020({ strict: true, allErrors: true, useDefaults: true, allowUnionTypes: true });
for (const keyword of ['x-secret', 'x-stackChoice', 'x-widget', 'x-fanout', 'x-rules']) ajv.addKeyword(keyword);

const compiled = new WeakMap<ParamsDoc, ValidateFunction>();

/** Throws on a schema this strict instance refuses; bundle import calls it too, so such a schema never reaches a run. */
export function paramsValidator(doc: ParamsDoc): ValidateFunction {
  const cached = compiled.get(doc);
  if (cached) return cached;
  const validate = ajv.compile(doc);
  compiled.set(doc, validate);
  return validate;
}

export function resolveParams(
  doc: ParamsDoc,
  input: Record<string, unknown>,
  env: ResolvedRun['env'],
): Record<string, unknown> {
  const values: Record<string, unknown> = structuredClone(input);
  const validate = paramsValidator(doc);
  if (!validate(values))
    throw new ParamsInvalid(
      (validate.errors ?? []).map((e) => ({ path: e.instancePath || '/', message: e.message ?? e.keyword })),
    );
  const problems = doc['x-rules'].flatMap((rule): ParamProblem[] => {
    try {
      return evaluateCondition(rule.expr, { params: values, env }, BASELINE_EXPR_CONTEXTS)
        ? []
        : [{ path: '/', message: rule.message }];
    } catch (error) {
      return [{ path: '/', message: `rule '${rule.expr}' could not be evaluated: ${getErrorMessage(error)}` }];
    }
  });
  if (problems.length > 0) throw new ParamsInvalid(problems);
  return values;
}

export function secretNames(doc: ParamsDoc): string[] {
  return Object.entries(doc.properties)
    .filter(([, prop]) => prop['x-secret'] === true)
    .map(([name]) => name);
}

export function redactParams(doc: ParamsDoc, values: Record<string, unknown>): Record<string, unknown> {
  const secrets = new Set(secretNames(doc));
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, secrets.has(k) ? '***' : v]));
}
