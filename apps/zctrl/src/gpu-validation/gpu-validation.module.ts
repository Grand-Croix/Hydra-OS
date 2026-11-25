import { Module, type OnModuleInit } from '@nestjs/common';

import { Dispatcher } from '@repo/agent-channel-server';
import type { ResultsService } from '../bullmq/results.service';
import { BULLMQ_RESULTS_SERVICE } from '../composition/composition-tokens';
import { ContextLogger } from '../logger/logger.service';
import { registerSagaDef } from '../saga-framework/saga-registry';

import { buildGpuValidationServiceFactory } from './gpu-validation-service-factory';
import { GpuValidationService } from './gpu-validation.service';
import { buildGpuValidationSaga } from './gpu-validation.workflow';
import { CheckCcModeStep } from './steps/check-cc-mode.step';
import { CheckGpusStep } from './steps/check-gpus.step';
import { PrepareScratchStep } from './steps/prepare-scratch.step';
import { ReportGpuvalStep } from './steps/report-gpuval.step';
import { RunGpuvalStep } from './steps/run-gpuval.step';

function buildFactory(dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) {
  return buildGpuValidationServiceFactory(
    dispatcher,
    results,
    logger,
    (jobId, dispatch, producer, log) => new GpuValidationService(jobId, dispatch, producer, log),
  );
}

const STEPS = [CheckGpusStep, CheckCcModeStep, PrepareScratchStep, RunGpuvalStep, ReportGpuvalStep] as const;

@Module({
  providers: STEPS.map((Step) => ({
    provide: Step,
    useFactory: (dispatcher: Dispatcher, results: ResultsService, logger: ContextLogger) =>
      new Step(buildFactory(dispatcher, results, logger)),
    inject: [Dispatcher, BULLMQ_RESULTS_SERVICE, ContextLogger],
  })),
  exports: [...STEPS],
})
export class GpuValidationModule implements OnModuleInit {
  constructor(
    private readonly checkGpus: CheckGpusStep,
    private readonly checkCcMode: CheckCcModeStep,
    private readonly prepareScratch: PrepareScratchStep,
    private readonly runGpuval: RunGpuvalStep,
    private readonly reportGpuval: ReportGpuvalStep,
  ) {}

  onModuleInit(): void {
    registerSagaDef(
      buildGpuValidationSaga({
        checkGpus: this.checkGpus,
        checkCcMode: this.checkCcMode,
        prepareScratch: this.prepareScratch,
        runGpuval: this.runGpuval,
        reportGpuval: this.reportGpuval,
      }),
    );
  }
}
