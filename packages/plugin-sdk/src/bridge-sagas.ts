import type { ZodTypeAny } from 'zod';

export type PluginSagaName = `plugin:${string}:${string}`;

const PLUGIN_SAGA_NAME_PATTERN = /^plugin:([a-z0-9-]+):([a-z0-9_]+)$/;

const PLUGIN_ID_PATTERN = /^[a-z0-9-]+$/;
const LOCAL_SAGA_NAME_PATTERN = /^[a-z0-9_]+$/;

export function isPluginSagaName(name: string): name is PluginSagaName {
  return PLUGIN_SAGA_NAME_PATTERN.test(name);
}

export function pluginSagaName(pluginId: string, saga: string): PluginSagaName {
  if (!PLUGIN_ID_PATTERN.test(pluginId)) {
    throw new Error(`Plugin id '${pluginId}' cannot namespace a bridge saga (expected ${PLUGIN_ID_PATTERN.source})`);
  }
  if (!LOCAL_SAGA_NAME_PATTERN.test(saga)) {
    throw new Error(`Bridge saga name '${saga}' is invalid (expected ${LOCAL_SAGA_NAME_PATTERN.source})`);
  }
  return `plugin:${pluginId}:${saga}`;
}

export function parsePluginSagaName(name: string): { pluginId: string; saga: string } | null {
  const [, pluginId, saga] = PLUGIN_SAGA_NAME_PATTERN.exec(name) ?? [];
  if (pluginId === undefined || saga === undefined) return null;
  return { pluginId, saga };
}

/** Hub-side token: enqueue a saga this plugin registered on the zone's bridges. The saga name is namespaced to the calling plugin. */
export const PLUGIN_BRIDGE_SAGAS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_BRIDGE_SAGAS');

export interface PluginBridgeSagaEnqueueRequest {
  /** Zone whose bridges run the saga; also the saga's subject, as for `network_scan`. */
  zoneId: string;
  /** Saga name as the plugin registered it on the bridge, without the `plugin:<id>:` prefix. */
  saga: string;
  /** Echoed back in every result (`metadata.original_payload`), so it must never carry a secret. */
  payload: Record<string, unknown>;
  /** Serialises this plugin's sagas that share the key, across every bridge of the zone. */
  lockKey?: string;
  /** Plan id to run under, so the caller can record it before the job exists; defaults to `<plugin id>-<uuid>`. */
  planId?: string;
}

export interface PluginBridgeSagaEnqueueResult {
  sagaName: PluginSagaName;
  planId: string;
}

export interface PluginBridgeSagas {
  enqueue(request: PluginBridgeSagaEnqueueRequest): Promise<PluginBridgeSagaEnqueueResult>;
}

/** Hub-side token: receive the results of this plugin's bridge sagas. */
export const PLUGIN_BRIDGE_RESULTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_BRIDGE_RESULTS');

interface PluginBridgeSagaResultBase {
  planId: string;
  /** Zone whose bridge reported the result. */
  zoneId: string;
  /** Saga name without the `plugin:<id>:` prefix. */
  saga: string;
  status: string;
  error: string | null;
  metadata: Record<string, unknown> | null;
}

export interface PluginBridgeSagaStepResult extends PluginBridgeSagaResultBase {
  kind: 'step';
  stepName: string;
  eventType: 'stage_changed' | 'job_failed' | 'job_completed' | 'job_blocked';
  attempt: number;
  result: Record<string, unknown> | null;
}

export interface PluginBridgeSagaCompletedResult extends PluginBridgeSagaResultBase {
  kind: 'completed';
  durationSeconds: number | null;
}

export type PluginBridgeSagaResult = PluginBridgeSagaStepResult | PluginBridgeSagaCompletedResult;

export type PluginBridgeResultHandler = (result: PluginBridgeSagaResult) => void | Promise<void>;

export interface PluginBridgeResults {
  /** One handler per saga; returns an unsubscribe function. */
  onResult(saga: string, handler: PluginBridgeResultHandler): () => void;
}

/** Bridge-side token: register a saga the hub can enqueue for this plugin. Register in `onModuleInit`, before the workers start. */
export const BRIDGE_PLUGIN_SAGAS = Symbol.for('@hydrahost/plugin-sdk/BRIDGE_PLUGIN_SAGAS');

export interface BridgePluginSagaContext {
  planId: string;
  stepName: string;
  payload: Record<string, unknown>;
  attempt: number;
  metadata: Record<string, unknown>;
  stepResults: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface BridgePluginSagaStep {
  name: string;
  operation?: string;
  /** A crashed RUNNING step re-runs on resume, so a step must be idempotent. */
  execute(ctx: BridgePluginSagaContext): Promise<unknown>;
  maxAttempts?: number;
  recovery?: ReadonlyArray<{ rewindTo: string; description: string }>;
}

export interface BridgePluginSagaDef {
  /** Local name; the host prefixes `plugin:<id>:`. */
  name: string;
  steps: readonly BridgePluginSagaStep[];
}

export interface BridgePluginSagas {
  register(def: BridgePluginSagaDef, payloadSchema: ZodTypeAny): void;
}

/** A failed step's `stepResult` is still published with the failure, so the hub can read a structured error. */
export class BridgePluginSagaStepError extends Error {
  constructor(
    message: string,
    readonly stepResult: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'BridgePluginSagaStepError';
  }
}
