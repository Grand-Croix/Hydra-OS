import type {
  BenchmarkDispatchFn,
  BenchmarkResultProducer,
  BenchmarkServiceLogger,
} from '../benchmarks/benchmark.service';
import { getErrorMessage } from '../common/error-utils';

export interface RunInferenceArgs {
  deviceId: string;
  suites: string[];
  imagePrefix: string;
  runnerTag: string;
}

export interface ReportInferenceArgs {
  planId: string;
  deviceId: unknown;
  testRunIds: Record<string, string>;
  suites: string[];
  runResult: Record<string, unknown>;
  gpuCheck: Record<string, unknown> | null;
}

const SUITE_TIMEOUT_S = 6 * 3600;

export class InferenceBenchmarkService {
  constructor(
    public readonly jobId: string,
    private readonly dispatch: BenchmarkDispatchFn,
    private readonly results: BenchmarkResultProducer,
    private readonly logger: BenchmarkServiceLogger,
  ) {}

  async run(args: RunInferenceArgs): Promise<Record<string, unknown>> {
    await this.logger.info(`Running inference benchmark suites ${args.suites.join(', ')} on device ${args.deviceId}`, {
      jobId: this.jobId,
    });
    try {
      const result = await this.dispatch(
        args.deviceId,
        'benchmark.runInferenceBenchmarks',
        { suites: args.suites, image_prefix: args.imagePrefix, runner_tag: args.runnerTag },
        { jobId: this.jobId, timeoutS: SUITE_TIMEOUT_S * args.suites.length },
      );
      await this.logger.info(
        `Inference benchmarks complete: ${Object.keys(result.summaries).length} suite(s) reported, ${result.failed_suites.length} failed`,
        { jobId: this.jobId },
      );
      return { summaries: result.summaries, failed_suites: result.failed_suites };
    } catch (error) {
      const message = getErrorMessage(error);
      await this.logger.warning(`Inference benchmarks could not run on device ${args.deviceId}: ${message}`, {
        jobId: this.jobId,
      });
      return { summaries: {}, failed_suites: [...args.suites], error: message };
    }
  }

  async report(args: ReportInferenceArgs): Promise<Record<string, unknown>> {
    const summaries = isRecord(args.runResult.summaries) ? args.runResult.summaries : {};
    const skipReason = typeof args.runResult.reason === 'string' ? args.runResult.reason : null;
    let reported = 0;
    for (const suite of args.suites) {
      const testRunId = args.testRunIds[suite];
      if (!testRunId) {
        await this.logger.warning(`No test run id for suite ${suite}; nothing to report`, { jobId: this.jobId });
        continue;
      }
      const summary = isRecord(summaries[suite]) ? summaries[suite] : undefined;
      const data = summary ?? {
        suite,
        skipped: skipReason !== null,
        failed: skipReason === null,
        reason:
          skipReason ??
          (typeof args.runResult.error === 'string' ? args.runResult.error : 'run.py did not produce a summary'),
        gpu_check: args.gpuCheck,
      };
      await this.results.enqueueResult({
        planId: args.planId,
        stepName: `inference_${suite}_result`,
        status: 'completed',
        deviceId: args.deviceId,
        eventType: 'stage_changed',
        actionType: 'benchmarks',
        result: {
          test_type: 'Inference',
          test_run_id: testRunId,
          test_passed: summary?.verdict === 'OK',
          data: { ...data, gpu_check: args.gpuCheck, deviceId: String(args.deviceId), jobId: testRunId },
        },
      });
      reported += 1;
    }
    await this.logger.info(`Inference benchmark results reported to hub for ${reported} suite(s)`, {
      jobId: this.jobId,
    });
    return { reported: true, suites_reported: reported, skipped: skipReason !== null };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
