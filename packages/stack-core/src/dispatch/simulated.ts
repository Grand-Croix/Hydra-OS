// SimulatedDispatcher — an in-process stand-in for the gRPC AgentControl stream.
//
// In production a real dispatcher implements the Dispatcher port over the
// AgentControl.Session stream (schemas/stack.proto): push DispatchStep to the
// enrolled agent on `hostId`, await its StepStatus exit code, return captured
// StepOutputs. This simulator runs the same contract entirely in-process so the
// standalone app reconciles real Stacks to convergence with no agents,
// no certificates, and no network — useful for development, demos, and tests.
//
// It honors the exit-code contract: by default every step "converges" (exit 0)
// and synthesizes deterministic content for each declared output so downstream
// `output` wiring resolves. Behavior is overridable per (role/step) to exercise
// failures, exit 75 (in progress), and exit 255 (degraded).

import type { Dispatcher, Logger, StepDispatch, StepResult } from '../core/index.js';
import { silentLogger } from '../core/index.js';

export interface ScriptedOutcome {
  /** Terminal exit code to return. Default 0. */
  exitCode?: number;
  /** Report SETUP_FAILED (payload never ran) instead of a terminal exit. */
  setupFailed?: boolean;
  /** Override captured output content by output name. Defaults are synthesized. */
  outputs?: Record<string, string>;
}

export interface SimulatedDispatcherOptions {
  logger?: Logger;
  /**
   * Per-step scripting, keyed by "role/step". Lets a test or demo force a
   * specific exit code or output. Unmatched steps converge (exit 0).
   */
  script?: Record<string, ScriptedOutcome>;
  /** Artificial latency per dispatch (ms). Default 0. */
  latencyMs?: number;
}

export class SimulatedDispatcher implements Dispatcher {
  private readonly logger: Logger;
  private readonly script: Record<string, ScriptedOutcome>;
  private readonly latencyMs: number;
  /** Observable record of every dispatch, for assertions/inspection. */
  readonly dispatched: StepDispatch[] = [];

  constructor(opts: SimulatedDispatcherOptions = {}) {
    this.logger = opts.logger ?? silentLogger;
    this.script = opts.script ?? {};
    this.latencyMs = opts.latencyMs ?? 0;
  }

  async dispatch(slice: StepDispatch): Promise<StepResult> {
    this.dispatched.push(slice);
    if (this.latencyMs > 0) await delay(this.latencyMs);

    const outcome = this.script[`${slice.role}/${slice.step}`] ?? {};
    this.logger.debug('sim dispatch', {
      stack: slice.stack,
      role: slice.role,
      step: slice.step,
      executor: slice.executor,
      scope: slice.scope,
      host: slice.hostId,
      inputs: slice.inputs.map((i) => i.name),
    });

    if (outcome.setupFailed) {
      return { outcome: 'setup_failed', exitCode: 0, outputs: {} };
    }

    const exitCode = outcome.exitCode ?? 0;
    const outputs: Record<string, string> = {};
    if (exitCode === 0) {
      for (const spec of slice.outputs) {
        outputs[spec.name] = outcome.outputs?.[spec.name] ?? synthesizeOutput(slice, spec.name);
      }
    }
    return {
      outcome: 'exited',
      exitCode,
      outputs,
      logPointer: `sim://${slice.step}`,
    };
  }
}

/**
 * Deterministic placeholder for a captured output. Real agents return the
 * actual file contents from out/<name>; this keeps wiring resolvable and
 * traceable (you can see which step minted a routed value).
 */
function synthesizeOutput(slice: StepDispatch, name: string): string {
  return `sim://${slice.stack}/${slice.role}/${slice.step}/${name}@${slice.hostId}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
