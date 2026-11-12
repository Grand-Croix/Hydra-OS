import { CORE_STEP_SPECS, type CoreStepId } from '@repo/local-lab-contract';

import type { StepImplLoader } from './index';

function legacy(id: CoreStepId): StepImplLoader {
  return async () => {
    const { getStep } = await import('../steps');
    const registered = getStep(id);
    return {
      id,
      needsDevice: true,
      parseArgs: (raw) => registered.parseParams(CORE_STEP_SPECS[id].with.parse(raw)),
      run: async ({ plan, args }) => {
        if (!plan) throw new Error(`step '${id}' needs a device`);
        await registered.exec(plan, args);
      },
    };
  };
}

export const CORE_STEP_LOADERS: Record<CoreStepId, StepImplLoader> = {
  provision: legacy('provision'),
  reprovision: legacy('reprovision'),
  'power-cycle': legacy('power-cycle'),
  'end-rental': legacy('end-rental'),
  'verify-os': legacy('verify-os'),
  'verify-layers': legacy('verify-layers'),
  'verify-disk': legacy('verify-disk'),
  'rescue-activate': legacy('rescue-activate'),
  'rescue-deactivate': legacy('rescue-deactivate'),
  'verify-cloud-init': legacy('verify-cloud-init'),
  'provision-ipxe-custom': legacy('provision-ipxe-custom'),
  'spoke-failover': legacy('spoke-failover'),
  'spoke-resume': legacy('spoke-resume'),
  'os-cycle': async () => (await import('./cycles')).osCycleStep,
  'disk-layout-cycle': async () => (await import('./cycles')).diskLayoutCycleStep,
  'plan.run': async () => (await import('./cycles')).planRunStep,
  'suite.run': async () => (await import('./suite')).suiteRunStep,
  'hub.request': async () => (await import('./api')).hubRequestStep,
  'lab.request': async () => (await import('./api')).labRequestStep,
  'lab.wait-run': async () => (await import('./api')).labWaitRunStep,
  'lab.poll': async () => (await import('./api')).labPollStep,
  assert: async () => (await import('./assert')).assertStep,
};
