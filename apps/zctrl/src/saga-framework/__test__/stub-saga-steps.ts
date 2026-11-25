import type { AdvisoryBootWait } from '../../boot-watch/boot-wait';
import type { SagaContext } from '../saga.types';

export const stubSagaStep: { execute: (ctx: SagaContext) => Promise<unknown> } = {
  execute: async () => undefined,
};

export const stubBootWait: AdvisoryBootWait = { advise: async () => undefined };
