import { Module, type OnModuleInit } from '@nestjs/common';

import { Dispatcher } from '@repo/agent-channel-server';
import type { ResultsService } from '../bullmq/results.service';
import { BULLMQ_RESULTS_SERVICE } from '../composition/composition-tokens';
import { ContextLogger } from '../logger/logger.service';
import { registerSagaDef } from '../saga-framework/saga-registry';

import { BenchmarkService } from './benchmark.service';
import { buildBenchmarksSaga } from './benchmarks.workflow';
import { buildSagaServiceFactory } from './saga-service-factory';
import { CheckCcModeStep } from './steps/check-cc-mode.step';
import { CheckGpusStep } from './steps/check-gpus.step';
import { ReportResultsStep } from './steps/report-results.step';
import { RunBenchmarksStep } from './steps/run-benchmarks.step';

function buildBenchmarkFactory(dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) {
  return buildSagaServiceFactory(
    dispatcher,
    results,
    logger,
    (jobId, dispatch, producer, log) => new BenchmarkService(jobId, dispatch, producer, log),
  );
}

@Module({
  providers: [
    {
      provide: CheckGpusStep,
      useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
        new CheckGpusStep(buildBenchmarkFactory(dispatcher, results, logger)),
      inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
    },
    {
      provide: CheckCcModeStep,
      useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
        new CheckCcModeStep(buildBenchmarkFactory(dispatcher, results, logger)),
      inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
    },
    {
      provide: RunBenchmarksStep,
      useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
        new RunBenchmarksStep(buildBenchmarkFactory(dispatcher, results, logger)),
      inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
    },
    {
      provide: ReportResultsStep,
      useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
        new ReportResultsStep(buildBenchmarkFactory(dispatcher, results, logger)),
      inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
    },
  ],
  exports: [CheckGpusStep, CheckCcModeStep, RunBenchmarksStep, ReportResultsStep],
})
export class BenchmarksModule implements OnModuleInit {
  constructor(
    private readonly checkGpus: CheckGpusStep,
    private readonly checkCcMode: CheckCcModeStep,
    private readonly runBenchmarks: RunBenchmarksStep,
    private readonly reportResults: ReportResultsStep,
  ) {}

  onModuleInit(): void {
    registerSagaDef(
      buildBenchmarksSaga({
        checkGpus: this.checkGpus,
        checkCcMode: this.checkCcMode,
        runBenchmarks: this.runBenchmarks,
        reportResults: this.reportResults,
      }),
    );
  }
}
