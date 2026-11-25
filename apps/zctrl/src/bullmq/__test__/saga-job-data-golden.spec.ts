// Replays the hub's golden saga.run plaintext and AAD (saga-job-data-v1) against the zone controller's
// routing expectations and
// saga payload registry; the hub-side writer is pinned in apps/api/src/zctrl/queue/__test__/saga-job-data-golden.spec.ts.
import { canonicalizeAad } from '@repo/crypto';
import { isRecord } from '@repo/utils';
import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { DIRECTION_HUB_TO_ZCTRL } from '../../zone-crypto/sealed-envelope.types';
import { buildBullmqConfig } from '../bullmq.config';
import { productionSagaPayloadSchemaRegistry } from '../saga-payload-schema-registry.provider';
import { validateSagaPayload } from '../saga-payload-validate';

interface SagaJobVector {
  saga_name: string;
  plan_id: string;
  device_id: string;
  payload: Record<string, unknown>;
  job_name: string;
  bullmq_job_id: string;
  plaintext: string;
  aad: Record<string, unknown>;
  aad_canonical: string;
}

interface SagaJobCorpus {
  version: string;
  zone_id: string;
  created_at: number;
  queue_name: string;
  jobs: SagaJobVector[];
}

const corpus = loadCorpus<SagaJobCorpus>({
  name: 'saga-job-data-v1',
  sha256: 'c914a19c36ef1626d7fe94e18dac87955d1977185583eaa1eaff578da963c930',
  minVectors: { jobs: 14 },
});

describe('saga-job-data-v1 golden corpus (zone-controller consumer)', () => {
  it('covers every production registry saga except sol', () => {
    const registry = Object.keys(productionSagaPayloadSchemaRegistry).filter((name) => name !== 'sol');
    expect(corpus.jobs.map((j) => j.saga_name).sort()).toEqual(registry.sort());
  });

  it('routes to the queue the zone controller consumes under its zone prefix', () => {
    expect(buildBullmqConfig({ BROKKR_ZONE_ID: corpus.zone_id }).bullmqQueueName).toBe(corpus.queue_name);
  });

  it.each(corpus.jobs.map((j) => [j.saga_name, j] as const))('%s plaintext carries the saga envelope', (_l, j) => {
    const opened: unknown = JSON.parse(j.plaintext);

    expect(opened).toEqual({ plan_id: j.plan_id, saga_name: j.saga_name, payload: j.payload, device_id: j.device_id });
    expect(Object.keys(isRecord(opened) ? opened : {})).toEqual(['plan_id', 'saga_name', 'payload', 'device_id']);
    expect(j.job_name).toBe('saga.run');
  });

  it.each(corpus.jobs.map((j) => [j.saga_name, j] as const))(
    '%s payload passes the zone controller registry schema',
    (_l, j) => {
      expect(() => validateSagaPayload(j.saga_name, j.payload, productionSagaPayloadSchemaRegistry)).not.toThrow();
    },
  );

  it.each(corpus.jobs.map((j) => [j.saga_name, j] as const))('%s AAD binds the expected routing', (_l, j) => {
    expect(j.aad).toEqual({
      aad_v: 1,
      zone_id: corpus.zone_id,
      queue_name: corpus.queue_name,
      direction: DIRECTION_HUB_TO_ZCTRL,
      job_id: j.plan_id,
      created_at: corpus.created_at,
    });
    expect(canonicalizeAad(j.aad).toString('utf8')).toBe(j.aad_canonical);
  });
});
