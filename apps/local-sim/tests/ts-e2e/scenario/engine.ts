import {
  evaluateCondition,
  type ExprValues,
  renderTemplates,
  type ResolvedRun,
  type ResolvedStep,
  type ScenarioChildPhase,
  STEP_EXPR_CONTEXTS,
} from '@repo/local-lab-contract';
import { getErrorMessage, sleep } from '@repo/utils';

import {
  HarnessFailure,
  StepFailure,
  type StepImpl,
  type StepImplRegistry,
  type StepRunInput,
} from '../plan/step-packs';
import type { PlanClients, PlanContext } from '../plan/types';
import type { ScenarioState } from './state';
import { parseDuration, withTimeout } from './timeout';

export type ScenarioPhaseName = ScenarioChildPhase;
export type StepOutcome = { status: 'passed' } | { status: 'skipped'; reason: string };

export const DEFAULT_STEP_TIMEOUT = '60m';

export interface EngineDeps {
  impls: StepImplRegistry;
  clients: () => Promise<PlanClients>;
  selectDevice: (clients: PlanClients, target: ResolvedRun['target']) => Promise<string | null>;
  resolveDataIp: (clients: PlanClients, deviceId: string) => Promise<string>;
  emit: (message: string) => void;
  persist: (state: ScenarioState) => void;
}

export function scenarioPhase(raw: string | undefined): ScenarioPhaseName {
  if (raw === undefined || raw === 'steps') return 'steps';
  if (raw === 'checks' || raw === 'cleanup') return raw;
  throw new Error(`SIM_SCENARIO_PHASE '${raw}' is not checks, steps or cleanup`);
}

export function stepsFor(run: ResolvedRun, phase: ScenarioPhaseName): ResolvedStep[] {
  if (phase === 'checks') return run.checks;
  return phase === 'cleanup' ? run.cleanup : run.steps;
}

export function stepTimeoutMs(step: ResolvedStep): number {
  const attempts = step.retry?.attempts ?? 1;
  const interval = parseDuration(step.retry?.interval ?? '0ms');
  return parseDuration(step.timeout ?? DEFAULT_STEP_TIMEOUT) * attempts + interval * (attempts - 1) + 60_000;
}

class NoDevice extends Error {}

/** A failure of the step's own work, the only failure `expect: fail` accepts. */
class WorkFailed extends Error {
  constructor(readonly failure: unknown) {
    super(getErrorMessage(failure));
  }
}

export class ScenarioEngine {
  constructor(
    private readonly run: ResolvedRun,
    private readonly state: ScenarioState,
    private readonly deps: EngineDeps,
  ) {}

  stepsFor(phase: ScenarioPhaseName): ResolvedStep[] {
    return stepsFor(this.run, phase);
  }

  private values(): ExprValues {
    const steps = Object.fromEntries(Object.entries(this.state.outputs).map(([id, outputs]) => [id, { outputs }]));
    return { params: this.run.params, env: this.run.env, baseline: { anchors: this.run.anchors }, steps };
  }

  private async deviceContext(): Promise<PlanContext> {
    const clients = await this.deps.clients();
    let { deviceId, dataIp } = this.state;
    if (deviceId === null || dataIp === null) {
      deviceId ??= await this.deps.selectDevice(clients, this.run.target);
      if (deviceId === null) throw new NoDevice('no device is available for this run');
      dataIp = await this.deps.resolveDataIp(clients, deviceId);
      this.state.deviceId = deviceId;
      this.state.dataIp = dataIp;
      this.deps.persist(this.state);
    }
    return { ...clients, deviceId, dataIp, scratch: this.state.scratch };
  }

  private async attempt(step: ResolvedStep, impl: StepImpl): Promise<Record<string, unknown>> {
    const values = this.values();
    const args = renderTemplates(step.with, values, STEP_EXPR_CONTEXTS);
    impl.parseArgs(args, step);
    const plan = impl.needsDevice ? await this.deviceContext() : null;
    const clients = () => this.startClients();
    const work = this.work(impl, { plan, step, args, values, clients, emit: this.deps.emit });
    const outputs = await withTimeout(work, parseDuration(step.timeout ?? DEFAULT_STEP_TIMEOUT), step.id);
    return outputs ?? {};
  }

  private async startClients(): Promise<PlanClients> {
    try {
      return await this.deps.clients();
    } catch (error) {
      throw new HarnessFailure(error);
    }
  }

  private async work(impl: StepImpl, input: StepRunInput): Promise<Record<string, unknown> | void> {
    try {
      return await impl.run(input);
    } catch (error) {
      if (error instanceof HarnessFailure) throw error.failure;
      throw new WorkFailed(error);
    }
  }

  async runStep(step: ResolvedStep, phase: ScenarioPhaseName): Promise<StepOutcome> {
    if (phase !== 'cleanup' && this.state.failed) return { status: 'skipped', reason: 'an earlier step failed' };
    try {
      return await this.tryStep(step);
    } catch (error) {
      if (phase !== 'cleanup') this.state.failed = true;
      this.deps.persist(this.state);
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private async tryStep(step: ResolvedStep): Promise<StepOutcome> {
    if (step.when !== undefined && !evaluateCondition(step.when, this.values(), STEP_EXPR_CONTEXTS))
      return { status: 'skipped', reason: 'when is false' };
    const impl = await this.deps.impls.get(step.step);
    const attempts = step.retry?.attempts ?? 1;
    const interval = parseDuration(step.retry?.interval ?? '0ms');
    let lastError: unknown = null;
    for (let n = 1; n <= attempts; n += 1) {
      if (n > 1) await sleep(interval);
      this.deps.emit(`▶ ${step.id} · ${step.label ?? step.step}${attempts > 1 ? ` (attempt ${n}/${attempts})` : ''}`);
      try {
        const outputs = await this.attempt(step, impl);
        if (step.expect === 'fail') {
          lastError = new Error(`step '${step.id}' was expected to fail but passed`);
          continue;
        }
        this.state.outputs[step.id] = outputs;
        this.deps.persist(this.state);
        return { status: 'passed' };
      } catch (caught) {
        if (caught instanceof NoDevice) {
          this.deps.persist(this.state);
          return { status: 'skipped', reason: caught.message };
        }
        const own = caught instanceof WorkFailed ? caught : null;
        const error = own ? own.failure : caught;
        if (error instanceof StepFailure) this.state.outputs[step.id] = error.outputs;
        if (own && step.expect === 'fail') {
          this.deps.persist(this.state);
          return { status: 'passed' };
        }
        lastError = error;
      }
    }
    throw lastError;
  }
}
