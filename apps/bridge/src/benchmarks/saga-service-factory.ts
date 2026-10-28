import type { Dispatcher } from '@repo/agent-channel-server';
import type { ResultsService } from '../bullmq/results.service';
import type { ContextLogger } from '../logger/logger.service';

import type { BenchmarkDispatchFn, BenchmarkResultProducer } from './benchmark.service';

export interface SagaServiceOptions {
  signal?: AbortSignal;
  workId?: string;
}

export interface SagaServiceFactory<T> {
  create: (jobId: string, options?: SagaServiceOptions) => Promise<T>;
}

export function buildSagaServiceFactory<T>(
  dispatcher: Dispatcher,
  results: ResultsService,
  logger: ContextLogger,
  construct: (
    jobId: string,
    dispatch: BenchmarkDispatchFn,
    producer: BenchmarkResultProducer,
    logger: ContextLogger,
  ) => T,
): SagaServiceFactory<T> {
  const producer: BenchmarkResultProducer = { enqueueResult: (args) => results.enqueueResult(args) };
  return {
    create: async (jobId, sagaOptions) => {
      let dispatchIndex = 0;
      const dispatch: BenchmarkDispatchFn = (deviceId, operation, input, options) =>
        dispatcher.dispatchTyped(deviceId, operation, input, {
          jobId: options?.jobId ?? null,
          timeoutS: options?.timeoutS ?? null,
          signal: sagaOptions?.signal,
          workId: sagaOptions?.workId === undefined ? undefined : `${sagaOptions.workId}:${dispatchIndex++}`,
        });
      return construct(jobId, dispatch, producer, logger);
    },
  };
}
