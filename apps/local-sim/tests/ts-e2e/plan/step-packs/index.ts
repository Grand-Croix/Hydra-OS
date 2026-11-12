import type { ExprValues, ResolvedStep } from '@repo/local-lab-contract';
import { getErrorMessage } from '@repo/utils';

import type { PlanClients, PlanContext } from '../types';
import { CORE_STEP_LOADERS } from './core';
import { NETWORK_STEP_LOADERS } from './network';

export interface StepRunInput<A = unknown> {
  plan: PlanContext | null;
  step: ResolvedStep;
  args: A;
  values: ExprValues;
  clients: () => Promise<PlanClients>;
  emit: (message: string) => void;
}

export interface StepImpl {
  id: string;
  needsDevice: boolean;
  /** Checks the rendered `with` before `run`; a throw here fails the step even under `expect: fail`. */
  parseArgs(raw: unknown, step: ResolvedStep): unknown;
  run(input: StepRunInput): Promise<Record<string, unknown> | void>;
}

interface TypedStepImpl<A> {
  id: string;
  needsDevice: boolean;
  parseArgs(raw: unknown, step: ResolvedStep): A;
  run(input: StepRunInput<A>): Promise<Record<string, unknown> | void>;
}

/** Close over a step's `parseArgs` + `run` so the registry holds any args shape without casts. */
export function defineStepImpl<A>(def: TypedStepImpl<A>): StepImpl {
  return {
    id: def.id,
    needsDevice: def.needsDevice,
    parseArgs: (raw, step) => def.parseArgs(raw, step),
    run: async (input) => def.run({ ...input, args: def.parseArgs(input.args, input.step) }),
  };
}

export type StepImplLoader = () => Promise<StepImpl>;

export interface StepImplRegistry {
  get(id: string): Promise<StepImpl>;
}

export class StepFailure extends Error {
  constructor(
    message: string,
    readonly outputs: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** A failure outside the step's own work, such as client start-up; it fails the step even under `expect: fail`. */
export class HarnessFailure extends Error {
  constructor(readonly failure: unknown) {
    super(getErrorMessage(failure));
  }
}

export function stepImplRegistry(): StepImplRegistry {
  const builtIn: Record<string, StepImplLoader> = { ...CORE_STEP_LOADERS, ...NETWORK_STEP_LOADERS };
  const loaders = new Map(Object.entries(builtIn));
  return {
    get: async (id) => {
      const loader = loaders.get(id);
      if (!loader) throw new Error(`unknown step '${id}' (known: ${[...loaders.keys()].join(', ')})`);
      return loader();
    },
  };
}
