import { CORE_STEP_SPECS, evaluateCondition, STEP_EXPR_CONTEXTS } from '@repo/local-lab-contract';

import { defineStepImpl, HarnessFailure } from './index';

export const assertStep = defineStepImpl({
  id: 'assert',
  needsDevice: false,
  parseArgs: (raw, step) => {
    CORE_STEP_SPECS.assert.with.parse(raw);
    if (!step.that) throw new Error(`assert step '${step.id}' has no 'that'`);
    return step.that;
  },
  run: async ({ args: that, values }) => {
    let holds: boolean;
    try {
      holds = evaluateCondition(that, values, STEP_EXPR_CONTEXTS);
    } catch (error) {
      throw new HarnessFailure(error);
    }
    if (!holds) throw new Error(`assert failed: ${that}`);
  },
});
