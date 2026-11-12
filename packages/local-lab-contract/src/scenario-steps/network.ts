import type { StepDefinition } from './core';

export const NETWORK_STEP_IDS = [] as const;
export type NetworkStepId = (typeof NETWORK_STEP_IDS)[number];

export const NETWORK_STEP_SPECS = {} satisfies Record<NetworkStepId, StepDefinition>;
