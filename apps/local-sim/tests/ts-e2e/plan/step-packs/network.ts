import type { NetworkStepId } from '@repo/local-lab-contract';

import type { StepImplLoader } from './index';

export const NETWORK_STEP_LOADERS: Record<NetworkStepId, StepImplLoader> = {};
