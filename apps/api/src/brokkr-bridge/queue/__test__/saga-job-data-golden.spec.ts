// Pins the plaintext and AAD BridgeQueueService seals for every saga.run job to the bridge's saga-job-data-v1 golden
// corpus; the bridge-side consumer is pinned in apps/bridge/src/bullmq/__test__/saga-job-data-golden.spec.ts.
import { canonicalizeAad } from '@repo/crypto';
import { loadBridgeWireVectors } from 'src/common/redis/__test__/bridge-wire-vectors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { LIFECYCLE_QUEUE_NAME } from '../../constants/queue.constants';
import { sagaNameSchema } from '../../types/queue.types';
import { BridgeQueueService } from '../bridge-queue.service';

const corpus = loadBridgeWireVectors(
  'saga-job-data-v1',
  'c914a19c36ef1626d7fe94e18dac87955d1977185583eaa1eaff578da963c930',
  z.object({
    zone_id: z.string(),
    created_at: z.number().int(),
    queue_name: z.string(),
    jobs: z.array(
      z.object({
        saga_name: sagaNameSchema,
        plan_id: z.string(),
        device_id: z.string(),
        payload: z.record(z.unknown()),
        job_name: z.string(),
        bullmq_job_id: z.string(),
        plaintext: z.string(),
        aad: z.record(z.unknown()),
        aad_canonical: z.string(),
      }),
    ),
  }),
);

function harness() {
  const seals: Array<{ zoneId: string; plaintext: string; aad: unknown }> = [];
  const adds: Array<{ name: string; data: unknown; jobId: unknown }> = [];
  const sealedEnvelope = {
    isZoneEnrolled: vi.fn(async () => true),
    sealHubToBridge: vi.fn(async (zoneId: string, plaintext: Buffer, aad: unknown) => {
      seals.push({ zoneId, plaintext: plaintext.toString('utf8'), aad });
      return { envelope_v: 1 };
    }),
  };
  const queue = {
    getJob: vi.fn(async () => undefined),
    add: vi.fn(async (name: string, data: unknown, opts: { jobId?: unknown }) => {
      adds.push({ name, data, jobId: opts.jobId });
      return {};
    }),
  };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  // @ts-expect-error the enqueue path only touches the seal pair, the three log levels and jobLogWriter.write
  const service = new BridgeQueueService({ host: 'localhost', port: 6379 }, sealedEnvelope, logger, { write: vi.fn() });
  // @ts-expect-error the enqueue path only calls getJob and add on the lifecycle queue
  vi.spyOn(service, 'getLifecycleQueue').mockReturnValue(queue);
  return { service, seals, adds };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('saga-job-data-v1 golden corpus (hub enqueue)', () => {
  it('names the lifecycle queue the AAD binds', () => {
    expect(LIFECYCLE_QUEUE_NAME).toBe(corpus.queue_name);
  });

  it.each(corpus.jobs.map((j) => [j.saga_name, j] as const))('%s seals the golden plaintext and AAD', async (_l, j) => {
    const { service, seals, adds } = harness();
    vi.spyOn(Date, 'now').mockReturnValue(corpus.created_at);

    await service.enqueueSagaJob(corpus.zone_id, j.saga_name, j.plan_id, j.payload, j.device_id);

    expect(seals).toEqual([{ zoneId: corpus.zone_id, plaintext: j.plaintext, aad: j.aad }]);
    expect(canonicalizeAad(seals[0]?.aad).toString('utf8')).toBe(j.aad_canonical);
    expect(adds).toEqual([{ name: j.job_name, data: { envelope_v: 1 }, jobId: j.bullmq_job_id }]);
  });
});
