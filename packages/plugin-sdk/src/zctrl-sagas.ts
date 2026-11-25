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
    throw new Error(
      `Plugin id '${pluginId}' cannot namespace a zone controller saga (expected ${PLUGIN_ID_PATTERN.source})`,
    );
  }
  if (!LOCAL_SAGA_NAME_PATTERN.test(saga)) {
    throw new Error(`Zone controller saga name '${saga}' is invalid (expected ${LOCAL_SAGA_NAME_PATTERN.source})`);
  }
  return `plugin:${pluginId}:${saga}`;
}

export function parsePluginSagaName(name: string): { pluginId: string; saga: string } | null {
  const [, pluginId, saga] = PLUGIN_SAGA_NAME_PATTERN.exec(name) ?? [];
  if (pluginId === undefined || saga === undefined) return null;
  return { pluginId, saga };
}

/** Hub-side token: enqueue a saga this plugin registered on the zone's zone controllers. The saga name is namespaced to the calling plugin. */
export const PLUGIN_ZONE_CONTROLLER_SAGAS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_BRIDGE_SAGAS');

export interface PluginZoneControllerSagaEnqueueRequest {
  /** Zone whose zone controllers run the saga; also the saga's subject, as for `network_scan`. */
  zoneId: string;
  /** Saga name as the plugin registered it on the zone controller, without the `plugin:<id>:` prefix. */
  saga: string;
  /** Echoed back in every result (`metadata.original_payload`), so it must never carry a secret. */
  payload: Record<string, unknown>;
  /** Serialises this plugin's sagas that share the key, across every zone controller of the zone. */
  lockKey?: string;
  /** Plan id to run under, so the caller can record it before the job exists; defaults to `<plugin id>-<uuid>`. */
  planId?: string;
}

export interface PluginZoneControllerSagaEnqueueResult {
  sagaName: PluginSagaName;
  planId: string;
}

export interface PluginZoneControllerSagas {
  enqueue(request: PluginZoneControllerSagaEnqueueRequest): Promise<PluginZoneControllerSagaEnqueueResult>;
}

/** Hub-side token: receive the results of this plugin's zone controller sagas. */
export const PLUGIN_ZONE_CONTROLLER_RESULTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_BRIDGE_RESULTS');

interface PluginZoneControllerSagaResultBase {
  planId: string;
  /** Zone whose zone controller reported the result. */
  zoneId: string;
  /** Saga name without the `plugin:<id>:` prefix. */
  saga: string;
  status: string;
  error: string | null;
  metadata: Record<string, unknown> | null;
}

export interface PluginZoneControllerSagaStepResult extends PluginZoneControllerSagaResultBase {
  kind: 'step';
  stepName: string;
  eventType: 'stage_changed' | 'job_failed' | 'job_completed' | 'job_blocked';
  attempt: number;
  result: Record<string, unknown> | null;
}

export interface PluginZoneControllerSagaCompletedResult extends PluginZoneControllerSagaResultBase {
  kind: 'completed';
  durationSeconds: number | null;
}

export type PluginZoneControllerSagaResult =
  | PluginZoneControllerSagaStepResult
  | PluginZoneControllerSagaCompletedResult;

export type PluginZoneControllerResultHandler = (result: PluginZoneControllerSagaResult) => void | Promise<void>;

export interface PluginZoneControllerResults {
  /** One handler per saga; returns an unsubscribe function. */
  onResult(saga: string, handler: PluginZoneControllerResultHandler): () => void;
}

/** Zone-controller-side token: register a saga the hub can enqueue for this plugin. Register in `onModuleInit`, before the workers start. */
export const ZONE_CONTROLLER_PLUGIN_SAGAS = Symbol.for('@hydrahost/plugin-sdk/BRIDGE_PLUGIN_SAGAS');

export interface ZoneControllerPluginSagaContext {
  planId: string;
  stepName: string;
  payload: Record<string, unknown>;
  attempt: number;
  metadata: Record<string, unknown>;
  stepResults: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface ZoneControllerPluginSagaStep {
  name: string;
  operation?: string;
  /** A crashed RUNNING step re-runs on resume, so a step must be idempotent. */
  execute(ctx: ZoneControllerPluginSagaContext): Promise<unknown>;
  maxAttempts?: number;
  recovery?: ReadonlyArray<{ rewindTo: string; description: string }>;
}

export interface ZoneControllerPluginSagaDef {
  /** Local name; the host prefixes `plugin:<id>:`. */
  name: string;
  steps: readonly ZoneControllerPluginSagaStep[];
}

export interface ZoneControllerPluginSagas {
  register(def: ZoneControllerPluginSagaDef, payloadSchema: ZodTypeAny): void;
}

/** A failed step's `stepResult` is still published with the failure, so the hub can read a structured error. */
export class ZoneControllerPluginSagaStepError extends Error {
  constructor(
    message: string,
    readonly stepResult: Record<string, unknown>,
  ) {
    super(message);
    // kept from the earlier SDK: a plugin may compare `error.name`
    this.name = 'BridgePluginSagaStepError';
  }
}

/** @deprecated Use `PLUGIN_ZONE_CONTROLLER_SAGAS`. */
export const PLUGIN_BRIDGE_SAGAS: typeof PLUGIN_ZONE_CONTROLLER_SAGAS = PLUGIN_ZONE_CONTROLLER_SAGAS;
/** @deprecated Use `PLUGIN_ZONE_CONTROLLER_RESULTS`. */
export const PLUGIN_BRIDGE_RESULTS: typeof PLUGIN_ZONE_CONTROLLER_RESULTS = PLUGIN_ZONE_CONTROLLER_RESULTS;
/** @deprecated Use `ZONE_CONTROLLER_PLUGIN_SAGAS`. */
export const BRIDGE_PLUGIN_SAGAS: typeof ZONE_CONTROLLER_PLUGIN_SAGAS = ZONE_CONTROLLER_PLUGIN_SAGAS;
/** @deprecated Use `PluginZoneControllerSagaEnqueueRequest`. */
export type PluginBridgeSagaEnqueueRequest = PluginZoneControllerSagaEnqueueRequest;
/** @deprecated Use `PluginZoneControllerSagaEnqueueResult`. */
export type PluginBridgeSagaEnqueueResult = PluginZoneControllerSagaEnqueueResult;
/** @deprecated Use `PluginZoneControllerSagas`. */
export type PluginBridgeSagas = PluginZoneControllerSagas;
/** @deprecated Use `PluginZoneControllerSagaStepResult`. */
export type PluginBridgeSagaStepResult = PluginZoneControllerSagaStepResult;
/** @deprecated Use `PluginZoneControllerSagaCompletedResult`. */
export type PluginBridgeSagaCompletedResult = PluginZoneControllerSagaCompletedResult;
/** @deprecated Use `PluginZoneControllerSagaResult`. */
export type PluginBridgeSagaResult = PluginZoneControllerSagaResult;
/** @deprecated Use `PluginZoneControllerResultHandler`. */
export type PluginBridgeResultHandler = PluginZoneControllerResultHandler;
/** @deprecated Use `PluginZoneControllerResults`. */
export type PluginBridgeResults = PluginZoneControllerResults;
/** @deprecated Use `ZoneControllerPluginSagaContext`. */
export type BridgePluginSagaContext = ZoneControllerPluginSagaContext;
/** @deprecated Use `ZoneControllerPluginSagaStep`. */
export type BridgePluginSagaStep = ZoneControllerPluginSagaStep;
/** @deprecated Use `ZoneControllerPluginSagaDef`. */
export type BridgePluginSagaDef = ZoneControllerPluginSagaDef;
/** @deprecated Use `ZoneControllerPluginSagas`. */
export type BridgePluginSagas = ZoneControllerPluginSagas;
/** @deprecated Use `ZoneControllerPluginSagaStepError`. */
export const BridgePluginSagaStepError = ZoneControllerPluginSagaStepError;
/** @deprecated Use `ZoneControllerPluginSagaStepError`. */
export type BridgePluginSagaStepError = ZoneControllerPluginSagaStepError;
