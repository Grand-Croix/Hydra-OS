import type { SagaPlanManifest, StepGroupId } from '@repo/utils';

import type { LifecyclePlan } from './plan.types';
import type { SagaDef, SagaStepDef } from './saga.types';

export function inGroup(group: StepGroupId, steps: SagaStepDef[]): SagaStepDef[] {
  return steps.map((step) => ({ ...step, group }));
}

// the plan holds the run order; the saga def holds the groups
export function buildPlanManifest(plan: LifecyclePlan, saga: SagaDef): SagaPlanManifest {
  const groups = new Map(saga.steps.map((step) => [step.name, step.group ?? null]));
  return {
    steps: plan.steps.map((step) => ({
      step_name: step.step_name,
      operation: step.operation || null,
      group: groups.get(step.step_name) ?? null,
    })),
  };
}
