import type { ApplyAction, BaselineLayerId, LayerChange, LayerDiff, PreflightItem, ResetMode } from '../../contract';

export const BASELINE_LAYERS = Symbol('BASELINE_LAYERS');

export type LayerRequirement = { ok: true } | { ok: false; reason: string };

export interface LayerCaptureInput {
  markId: string | null;
  changeIds: readonly string[];
}

export interface LayerCapture {
  available: boolean;
  reason: string | null;
  doc: unknown;
  excluded: readonly { path: string; reason: string }[];
}

/** The bundle whose documents a run converges to; a layer that writes hub data keys its writes on it. */
export interface LayerBundle {
  id: string;
  digest: string;
}

export interface LayerApplyContext {
  scenarioRunId: string;
  bundle: LayerBundle;
  reset: ResetMode;
  allowDataLoss: boolean;
  baseline: Partial<Record<BaselineLayerId, unknown>>;
  emit(text: string): void;
  runStackOp(opId: string, opts?: { allowDataLoss?: boolean }): Promise<void>;
  applyAction(action: ApplyAction): Promise<void>;
  /** Adds a ledger run the layer started outside `runStackOp`, so the scenario run lists its log. */
  recordRun(ledgerRunId: string): void;
}

/** `desired` and `snapshot` are each layer's own documents; a layer parses what it receives. */
export interface BaselineLayer {
  readonly id: BaselineLayerId;
  requires(): LayerRequirement;
  capture(input: LayerCaptureInput): Promise<LayerCapture>;
  plan(desired: unknown, bundle: LayerBundle): Promise<LayerChange | null>;
  apply(desired: unknown, ctx: LayerApplyContext): Promise<void>;
  verify(desired: unknown, bundle: LayerBundle): Promise<LayerDiff[]>;
  snapshot(desired: unknown): Promise<unknown>;
  restore(snapshot: unknown, ctx: LayerApplyContext): Promise<void>;
  /** Preflight items for one document; a layer with no document rules leaves it out. */
  checks?(desired: unknown): Promise<PreflightItem[]>;
}

export class LayerUnavailable extends Error {}
