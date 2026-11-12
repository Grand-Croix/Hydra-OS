import { describe, expect, it } from 'vitest';

import { gpuValidationSagaPayloadSchema } from '../gpu-validation.schema';

const basePayload = {
  device_id: 'dev-1',
  test_run_id: 'run-1',
  profile: 'standard',
  image_prefix: 'brokkr.lan:5000/b/',
  runner_tag: 'v1.0.0',
  scratch_allowlist: [{ serial: 'S1', wwn: 'eui.0001' }],
};

describe('gpuValidationSagaPayloadSchema', () => {
  it('carries the payload the hub sends', () => {
    const payload = { ...basePayload, tests: ['health', 'primitives.gemm'], expect_gpus: 8 };
    expect(gpuValidationSagaPayloadSchema.parse(payload)).toEqual(payload);
  });

  it.each(['quick', 'standard', 'full'])('accepts the %s profile', (profile) => {
    expect(gpuValidationSagaPayloadSchema.safeParse({ ...basePayload, profile }).success).toBe(true);
  });

  it('rejects an unknown profile', () => {
    expect(gpuValidationSagaPayloadSchema.safeParse({ ...basePayload, profile: 'soak' }).success).toBe(false);
  });

  it.each(['Health', 'health;rm', 'primitives.', ''])('rejects the test selection %j', (test) => {
    expect(gpuValidationSagaPayloadSchema.safeParse({ ...basePayload, tests: [test] }).success).toBe(false);
  });

  it('rejects an empty test selection', () => {
    expect(gpuValidationSagaPayloadSchema.safeParse({ ...basePayload, tests: [] }).success).toBe(false);
  });

  it('rejects a GPU count below one', () => {
    expect(gpuValidationSagaPayloadSchema.safeParse({ ...basePayload, expect_gpus: 0 }).success).toBe(false);
  });

  it('requires the scratch allowlist', () => {
    const { scratch_allowlist: _, ...withoutAllowlist } = basePayload;
    expect(gpuValidationSagaPayloadSchema.safeParse(withoutAllowlist).success).toBe(false);
  });

  it('rejects an allowlist entry with an unknown key', () => {
    const result = gpuValidationSagaPayloadSchema.safeParse({
      ...basePayload,
      scratch_allowlist: [{ serial: 'S1', wwn: null, device: 'nvme1n1' }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown payload key', () => {
    expect(gpuValidationSagaPayloadSchema.safeParse({ ...basePayload, extra: true }).success).toBe(false);
  });
});
