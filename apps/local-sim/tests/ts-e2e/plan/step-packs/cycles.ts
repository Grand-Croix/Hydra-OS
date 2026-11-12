import { CORE_STEP_SPECS } from '@repo/local-lab-contract';

import { preparePlan, runPreparedPlan } from '../run-plan';
import { getStep } from '../steps';
import type { PlanContext } from '../types';
import { validatePlan } from '../validate-plan';
import { defineStepImpl } from './index';

function requirePlan(plan: PlanContext | null, id: string): PlanContext {
  if (!plan) throw new Error(`step '${id}' needs a device`);
  return plan;
}

export const osCycleStep = defineStepImpl({
  id: 'os-cycle',
  needsDevice: true,
  parseArgs: (raw) => CORE_STEP_SPECS['os-cycle'].with.parse(raw),
  run: async ({ plan, args }) => {
    const ctx = requirePlan(plan, 'os-cycle');
    for (const [i, slug] of args.osSlugs.entries()) {
      await getStep(i === 0 ? 'provision' : 'reprovision').exec(ctx, {
        deploymentName: `e2e-baseos-${slug}`,
        osSlug: slug,
      });
      await getStep('verify-os').exec(ctx, {});
    }
  },
});

export const diskLayoutCycleStep = defineStepImpl({
  id: 'disk-layout-cycle',
  needsDevice: true,
  parseArgs: (raw) => CORE_STEP_SPECS['disk-layout-cycle'].with.parse(raw),
  run: async ({ plan, args }) => {
    const ctx = requirePlan(plan, 'disk-layout-cycle');
    for (const [i, layout] of args.layouts.entries()) {
      await getStep(i === 0 ? 'provision' : 'reprovision').exec(ctx, {
        deploymentName: `e2e-disklayout-${i}`,
        diskLayout: layout,
      });
      await getStep('verify-disk').exec(ctx, {});
    }
  },
});

// the scenario's target picks the device, so the nested plan's own select does not apply
export const planRunStep = defineStepImpl({
  id: 'plan.run',
  needsDevice: true,
  parseArgs: (raw) => preparePlan(validatePlan(CORE_STEP_SPECS['plan.run'].with.parse(raw).plan)),
  run: async ({ plan, args }) => runPreparedPlan(requirePlan(plan, 'plan.run'), args),
});
