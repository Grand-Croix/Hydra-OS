import { Controller, Get, Inject, Optional, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { getGrpcServerStatus } from '@repo/agent-channel-server';
import { getBullmqConfig } from '../bullmq/bullmq.config.js';
import { BullmqQueueService, type BullmqQueue } from '../bullmq/queue.service.js';
import { extractClientIpFromRequest } from '../common/middleware/client-ip.js';
import { RedisService } from '../common/redis/redis.service.js';
import { apiDoc } from '../docs/api-doc.js';
import { getLeaderService } from '../leader-election/leader-election.service.js';
import { logDebug } from '../logger/logger.service.js';
import { SnmpEngine } from '../snmp/engine.js';
import { LIVE_CONTACT_RECORDER, type LiveContactRecorder } from './live-contact.recorder.js';
import { getZctrlVersion } from './zctrl.config.js';

async function safeQueueDepth(queue: BullmqQueue | null): Promise<number | null> {
  if (queue === null || queue.getJobCounts === undefined) return null;
  try {
    const counts = await queue.getJobCounts('wait', 'active', 'delayed');
    return (counts.wait ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0);
  } catch {
    return null;
  }
}

apiDoc({
  method: 'get',
  path: '/api/health',
  summary: 'Zone controller health and readiness',
  responses: { 200: 'Subsystem health; the body status is OK or degraded' },
});

@Controller()
export class HealthController {
  constructor(
    private readonly snmpEngine: SnmpEngine,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly bullmq?: BullmqQueueService,
    @Optional() @Inject(LIVE_CONTACT_RECORDER) private readonly recordLiveContact?: LiveContactRecorder,
  ) {}

  @Get('api/health')
  async healthCheck(@Req() req?: FastifyRequest): Promise<Record<string, unknown>> {
    try {
      await logDebug('Health check request received');
    } catch {
      // Logger failure must not flap k8s/Nomad readiness.
    }

    await this.noteLiveContact(req);

    let snmpStatus: string;
    try {
      if (this.snmpEngine.isClosed()) {
        snmpStatus = 'closed';
      } else if (this.snmpEngine.isStarted()) {
        snmpStatus = 'ok';
      } else {
        snmpStatus = 'not_initialized';
      }
    } catch {
      snmpStatus = 'error';
    }

    let redisStatus: 'ok' | 'failed' | 'not_initialized' = 'not_initialized';
    if (this.redis !== undefined) {
      try {
        redisStatus = (await this.redis.ping()) ? 'ok' : 'failed';
      } catch {
        redisStatus = 'failed';
      }
    }

    let lifecycleDepth: number | null = null;
    let collectionDepth: number | null = null;
    if (this.bullmq !== undefined) {
      try {
        lifecycleDepth = await safeQueueDepth(await this.bullmq.getLifecycleQueue());
      } catch {
        lifecycleDepth = null;
      }
      try {
        collectionDepth = await safeQueueDepth(await this.bullmq.getCollectionQueue());
      } catch {
        collectionDepth = null;
      }
    }

    let leader: boolean | null = null;
    try {
      const leaderService = getLeaderService();
      leader = leaderService ? leaderService.isLeader : null;
    } catch {
      leader = null;
    }

    let grpcStatus: 'ok' | 'failed' | 'not_initialized' = 'not_initialized';
    try {
      const snapshot = getGrpcServerStatus();
      if (snapshot === null) {
        grpcStatus = 'not_initialized';
      } else if (snapshot.bound) {
        grpcStatus = 'ok';
      } else {
        grpcStatus = 'failed';
      }
    } catch {
      grpcStatus = 'failed';
    }

    // not_initialized counts as ok so the boot window doesn't flap readiness; HTTP stays 200 — probes consume the body's `status`.
    // snmpStatus is 'not_initialized' when SNMP_ENABLED is false (engine never started), which is intentional and healthy.
    const snmpOk = snmpStatus === 'ok' || snmpStatus === 'not_initialized';
    const queueLifecycleOk = this.bullmq === undefined || lifecycleDepth !== null;
    const queueCollectionOk = this.bullmq === undefined || collectionDepth !== null;
    const grpcOk = grpcStatus === 'ok' || grpcStatus === 'not_initialized';
    const subsystemsOk =
      snmpOk &&
      (redisStatus === 'ok' || redisStatus === 'not_initialized') &&
      queueLifecycleOk &&
      queueCollectionOk &&
      grpcOk;
    const status = subsystemsOk ? 'OK' : 'degraded';

    const config = getBullmqConfig();
    return {
      status,
      bridge_version: getZctrlVersion(),
      snmp_engine: snmpStatus,
      redis: redisStatus,
      queue_depth: {
        [config.bullmqQueueName]: lifecycleDepth,
        [config.collectionQueueName]: collectionDepth,
      },
      grpc: grpcStatus,
      leader,
    };
  }

  // the live initrd hits this endpoint before it fetches the iso; a marker failure must not flap readiness
  private async noteLiveContact(req: FastifyRequest | undefined): Promise<void> {
    if (req === undefined || this.recordLiveContact === undefined) return;
    try {
      await this.recordLiveContact(extractClientIpFromRequest(req.headers, req.ip ?? null));
    } catch {
      // Same rule as the subsystem probes above: never fail the health check over telemetry.
    }
  }
}
