import {
  pluginSagaName,
  type PluginZoneControllerResultHandler,
  type PluginZoneControllerResults,
  type PluginZoneControllerSagaEnqueueRequest,
  type PluginZoneControllerSagaEnqueueResult,
  type PluginZoneControllerSagas,
} from '@hydrahost/plugin-sdk';
import { randomUUID } from 'crypto';
import type { ZctrlQueueService } from '../queue/zctrl-queue.service';
import type { PluginZctrlResultRouter } from './plugin-zctrl-result-router';

// A plan id becomes part of the BullMQ job id, which must not contain ':'.
const PLAN_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export class HostPluginZctrlSagas implements PluginZoneControllerSagas {
  constructor(
    private readonly queue: Pick<ZctrlQueueService, 'enqueueSagaJobOrCoalesce'>,
    private readonly pluginId: string,
  ) {}

  async enqueue(request: PluginZoneControllerSagaEnqueueRequest): Promise<PluginZoneControllerSagaEnqueueResult> {
    const sagaName = pluginSagaName(this.pluginId, request.saga);
    if (request.lockKey !== undefined && request.lockKey === '') {
      throw new Error(`Plugin '${this.pluginId}' passed an empty lockKey for zone controller saga '${request.saga}'`);
    }

    if (request.planId !== undefined && !PLAN_ID_PATTERN.test(request.planId)) {
      throw new Error(
        `Plugin '${this.pluginId}' passed plan id '${request.planId}' for zone controller saga '${request.saga}'; ` +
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

export class HostPluginZctrlResults implements PluginZoneControllerResults {
  constructor(
    private readonly router: Pick<PluginZctrlResultRouter, 'register'>,
    private readonly pluginId: string,
  ) {}

  onResult(saga: string, handler: PluginZoneControllerResultHandler): () => void {
    return this.router.register(pluginSagaName(this.pluginId, saga), handler);
  }
}
