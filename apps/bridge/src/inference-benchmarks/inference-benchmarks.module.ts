import { Module, type OnModuleInit } from '@nestjs/common';

import { Dispatcher } from '@repo/agent-channel-server';
import { BenchmarksModule } from '../benchmarks/benchmarks.module';
import { buildSagaServiceFactory } from '../benchmarks/saga-service-factory';
import { CheckGpusStep } from '../benchmarks/steps/check-gpus.step';
import type { ResultsService } from '../bullmq/results.service';
import { BULLMQ_RESULTS_SERVICE } from '../composition/composition-tokens';
import { ContextLogger } from '../logger/logger.service';
import { registerSagaDef } from '../saga-framework/saga-registry';

import { InferenceBenchmarkService } from './inference-benchmark.service';
import { buildInferenceBenchmarksSaga } from './inference-benchmarks.workflow';
import { ReportInferenceResultsStep } from './steps/report-inference-results.step';
import { RunInferenceBenchmarksStep } from './steps/run-inference-benchmarks.step';

function buildInferenceFactory(dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) {
  return buildSagaServiceFactory(
    dispatcher,
    results,
    logger,
    (jobId, dispatch, producer, log) => new InferenceBenchmarkService(jobId, dispatch, producer, log),
  );
}

@Module({
  imports: [BenchmarksModule],
  providers: [
    {
      provide: RunInferenceBenchmarksStep,
      useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
        new RunInferenceBenchmarksStep(buildInferenceFactory(dispatcher, results, logger)),
      inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
    },
    {
      provide: ReportInferenceResultsStep,
      useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
        new ReportInferenceResultsStep(buildInferenceFactory(dispatcher, results, logger)),
      inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
    },
  ],
  exports: [RunInferenceBenchmarksStep, ReportInferenceResultsStep],
})
export class InferenceBenchmarksModule implements OnModuleInit {
  constructor(
    private readonly checkGpus: CheckGpusStep,
    private readonly runInferenceBenchmarks: RunInferenceBenchmarksStep,
    private readonly reportInferenceResults: ReportInferenceResultsStep,
  ) {}

  onModuleInit(): void {
    registerSagaDef(
      buildInferenceBenchmarksSaga({
        checkGpus: this.checkGpus,
        runInferenceBenchmarks: this.runInferenceBenchmarks,
        reportInferenceResults: this.reportInferenceResults,
      }),
    );
  }
}
