import { describe, expect, it } from 'vitest';

import { jobResultEnvelopeSchema } from '../job-result.js';

const STEP_RESULT = {
  plan_id: 'plan-1',
  step_name: 'tee_config',
  operation: 'Configure TEE',
  status: 'completed',
  device_id: 'device-1',
  zone_prefix: 'zone-1',
  event_type: 'job_completed',
  action_type: 'provision',
  result: { action: 'enabled', success: true },
  error: null,
  attempt: 1,
  metadata: null,
  timestamp: 1_760_000_000.5,
};

const PLAN_ROW = {
  ...STEP_RESULT,
  step_name: '__plan__',
  operation: null,
  status: 'running',
  event_type: 'stage_changed',
  result: { steps: [{ step_name: 'tee_config', operation: 'Configure TEE', group: 'prepare' }] },
  attempt: 0,
  metadata: { saga_name: 'provision' },
};

describe('jobResultEnvelopeSchema', () => {
  it('parses a step result a current zone controller sends', () => {
    expect(jobResultEnvelopeSchema.parse(STEP_RESULT)).toEqual(STEP_RESULT);
  });

  it('parses the deadline and budget of a running wait step', () => {
    const running = {
      ...STEP_RESULT,
      status: 'running',
      event_type: 'stage_changed',
      result: null,
      deadline_at_ms: 1_760_000_900_000,
      budget_ms: 900_000,
    };
    expect(jobResultEnvelopeSchema.parse(running)).toEqual(running);
  });

  it('parses a warning the zone controller attached to a step', () => {
    const warned = { ...STEP_RESULT, warning: { code: 'PXE-117', message: 'The host did not chain to iPXE' } };
    expect(jobResultEnvelopeSchema.parse(warned)).toEqual(warned);
  });

  it('parses the plan row whose result lists the steps of a run', () => {
    expect(jobResultEnvelopeSchema.parse(PLAN_ROW)).toEqual(PLAN_ROW);
  });

  it('keeps a field it does not declare', () => {
    expect(jobResultEnvelopeSchema.parse({ ...STEP_RESULT, newer_field: 'kept' })).toMatchObject({
      newer_field: 'kept',
    });
  });

  it('defaults a missing attempt to 0', () => {
    expect(jobResultEnvelopeSchema.parse({ ...STEP_RESULT, attempt: undefined }).attempt).toBe(0);
  });

  it.each([
    { label: 'an unknown event_type', patch: { event_type: 'job_paused' } },
    { label: 'a missing plan_id', patch: { plan_id: undefined } },
    { label: 'a string timestamp', patch: { timestamp: '1760000000' } },
    { label: 'a fractional deadline_at_ms', patch: { deadline_at_ms: 1.5 } },
    { label: 'a warning without a code', patch: { warning: { message: 'The host did not chain to iPXE' } } },
  ])('rejects $label', ({ patch }) => {
    expect(jobResultEnvelopeSchema.safeParse({ ...STEP_RESULT, ...patch }).success).toBe(false);
  });
});
