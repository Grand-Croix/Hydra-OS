import {
  pluginSagaName,
  type PluginBridgeResultHandler,
  type PluginBridgeResults,
  type PluginBridgeSagaEnqueueRequest,
  type PluginBridgeSagaEnqueueResult,
  type PluginBridgeSagas,
} from '@hydrahost/plugin-sdk';
import { randomUUID } from 'crypto';
import type { BridgeQueueService } from '../queue/bridge-queue.service';
import type { PluginBridgeResultRouter } from './plugin-bridge-result-router';

// A plan id becomes part of the BullMQ job id, which must not contain ':'.
const PLAN_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export class HostPluginBridgeSagas implements PluginBridgeSagas {
  constructor(
    private readonly queue: Pick<BridgeQueueService, 'enqueueSagaJobOrCoalesce'>,
    private readonly pluginId: string,
  ) {}

  async enqueue(request: PluginBridgeSagaEnqueueRequest): Promise<PluginBridgeSagaEnqueueResult> {
    const sagaName = pluginSagaName(this.pluginId, request.saga);
    if (request.lockKey !== undefined && request.lockKey === '') {
      throw new Error(`Plugin '${this.pluginId}' passed an empty lockKey for bridge saga '${request.saga}'`);
    }

    if (request.planId !== undefined && !PLAN_ID_PATTERN.test(request.planId)) {
      throw new Error(
        `Plugin '${this.pluginId}' passed plan id '${request.planId}' for bridge saga '${request.saga}'; ` +
          `a plan id is 1-128 characters of [A-Za-z0-9_-]`,
      );
    }
    const planId = request.planId ?? `${this.pluginId}-${randomUUID()}`;
    const payload =
      request.lockKey === undefined ? { ...request.payload } : { ...request.payload, lock_key: request.lockKey };
    // BullMQ rejects a custom job id containing ':' unless it splits into exactly three parts, so the namespaced saga name never goes into one.
    const jobId = `${request.zoneId}-plugin-${this.pluginId}-${request.saga}-${planId}`;

    await this.queue.enqueueSagaJobOrCoalesce(request.zoneId, sagaName, planId, payload, request.zoneId, {
      coalesceKey: jobId,
    });
    return { sagaName, planId };
  }
}

export class HostPluginBridgeResults implements PluginBridgeResults {
  constructor(
    private readonly router: Pick<PluginBridgeResultRouter, 'register'>,
    private readonly pluginId: string,
  ) {}

  onResult(saga: string, handler: PluginBridgeResultHandler): () => void {
    return this.router.register(pluginSagaName(this.pluginId, saga), handler);
  }
}
