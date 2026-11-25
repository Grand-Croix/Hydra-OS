import type { BootCode, StepGroupId } from '@repo/utils';

export interface StepWarning {
  code: BootCode;
  message: string;
}

export interface StepDeadline {
  deadline_at_ms: number;
  budget_ms: number;
}

export interface RecoveryAction {
  rewindTo: string;
  description: string;
}

export interface SagaContext {
  planId: string;
  stepName: string;
  deviceId: unknown;
  payload: Record<string, unknown>;
  jobId: string;
  attempt: number;
  metadata: Record<string, unknown>;
  stepResults: Record<string, unknown>;
  signal?: AbortSignal;
  workId?: string;
  // a wait step publishes its own deadline once it knows it; the runner sends it beside the running result
  publishDeadline?: (deadline: StepDeadline) => Promise<void>;
  // a warning rides the step's completion notification beside its result, so a completed step can still flag one
  attachWarning?: (warning: StepWarning) => void;
}

export interface SagaStepExecutor {
  execute: (ctx: SagaContext) => Promise<unknown>;
}

export interface SagaStepDef {
  name: string;
  operation?: string;
  group?: StepGroupId;
  execute: (ctx: SagaContext) => Promise<unknown>;
  recovery?: RecoveryAction[];
  maxAttempts?: number;
  // the result echoes dispatched payload values (SSH keys, tokens), so the persisted plan holds it encrypted
  encryptResult?: boolean;
}

export interface SagaDef {
  name: string;
  steps: SagaStepDef[];
}

export type RewindTo = string;
