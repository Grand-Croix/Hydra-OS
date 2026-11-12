import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setGrpcServerStatus } from '@repo/agent-channel-server';
import { getBullmqConfig } from '../../bullmq/bullmq.config.js';
import { BullmqQueueService } from '../../bullmq/queue.service.js';
import { createRealBullmqQueueFactory } from '../../composition/bullmq-factories.js';
import { SnmpEngine } from '../../snmp/engine.js';
import { HealthController } from '../health.controller.js';

const counts = vi.hoisted((): Record<string, Record<string, number>> => ({}));

// Stands in for BullMQ's Queue so the health probe reads depths through the production wrapper, not a test fake.
vi.mock('bullmq', async (importOriginal) => {
  const actual = await importOriginal<typeof import('bullmq')>();
  class FakeQueue {
    constructor(readonly name: string) {}
    async getJobCounts(...states: string[]): Promise<Record<string, number>> {
      const known = counts[this.name] ?? {};
      return Object.fromEntries(states.map((state) => [state, known[state] ?? 0]));
    }
    async close(): Promise<void> {}
  }
  return { ...actual, Queue: FakeQueue };
});

describe('GET /api/health through the real BullMQ queue factory', () => {
  beforeEach(() => {
    setGrpcServerStatus({ bound: true, internalHost: '127.0.0.1', internalPort: 9082 });
  });
  afterEach(() => {
    setGrpcServerStatus(null);
    for (const key of Object.keys(counts)) delete counts[key];
  });

  it('reports integer queue depths and status OK on a healthy bridge', async () => {
    const cfg = getBullmqConfig();
    counts[cfg.bullmqQueueName] = { wait: 2, active: 1, delayed: 4 };
    counts[cfg.collectionQueueName] = { wait: 0, active: 0, delayed: 0 };
    const bullmq = new BullmqQueueService(createRealBullmqQueueFactory());

    const body = await new HealthController(new SnmpEngine(), undefined, bullmq).healthCheck();

    expect(body.queue_depth).toEqual({ [cfg.bullmqQueueName]: 7, [cfg.collectionQueueName]: 0 });
    expect(body.status).toBe('OK');
  });
});
