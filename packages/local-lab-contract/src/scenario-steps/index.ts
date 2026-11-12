import { z } from 'zod';

import { CORE_STEP_SPECS, type StepSpecBody } from './core';
import { NETWORK_STEP_SPECS } from './network';

export { CORE_STEP_IDS, CORE_STEP_SPECS, type CoreStepId, type StepSpecBody } from './core';
export { NETWORK_STEP_IDS, NETWORK_STEP_SPECS, type NetworkStepId } from './network';

export const StepSpecSchema = z.object({
  id: z.string().min(1).describe('Step id used in steps.yaml'),
  label: z.string().describe('Human label'),
  area: z.enum(['core', 'network']).describe('The catalog file that declares the step'),
  withSchema: z.record(z.unknown()).describe('JSON Schema (2020-12) for `with`'),
  outputSchema: z.record(z.unknown()).describe('JSON Schema for the step outputs'),
  requires: z
    .object({
      device: z.boolean().describe('The step needs a fleet device'),
      hub: z.boolean().describe('The step needs the hub'),
      lab: z.boolean().describe('The step calls the control-center API'),
    })
    .describe('What the step needs to run'),
});
export type StepSpec = z.infer<typeof StepSpecSchema>;

// picks the serializable fields, so a step's Zod `with` never reaches a JSON response
const toSpecs = (area: StepSpec['area'], record: Record<string, StepSpecBody>): StepSpec[] =>
  Object.entries(record).map(([id, { label, withSchema, outputSchema, requires }]) => ({
    id,
    area,
    label,
    withSchema,
    outputSchema,
    requires,
  }));

export const PUBLIC_STEP_SPECS: readonly StepSpec[] = [
  ...toSpecs('core', CORE_STEP_SPECS),
  ...toSpecs('network', NETWORK_STEP_SPECS),
];
