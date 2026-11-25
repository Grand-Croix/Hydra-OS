import { describe, expect, it, vi } from 'vitest';

import type { LifecyclePlan } from '../../saga-framework/plan.types';
import { JobStatus } from '../../saga-framework/state.types';
import { buildDiscoveryFetchRecorder, buildDiscoveryIsoRecorder } from '../boot-fetch.recorders.js';

function plan(deviceId: string): LifecyclePlan {
  return {
    plan_id: 'job-7',
    device_id: deviceId,
    job_class: 'commission',
    status: JobStatus.RUNNING,
    created_at: 1,
    started_at: 1,
    completed_at: null,
    error: null,
    metadata: {},
    steps: [],
  };
}

describe('buildDiscoveryFetchRecorder', () => {
  it('writes discovery:fetch:<mac> with the file for a day under the job', async () => {
    const set = vi.fn(async (_key: string, _value: string, _ttl?: number, _jobId?: string) => 'OK');
    const before = Date.now();

    await buildDiscoveryFetchRecorder({ set })('job-7', '00-11-22-33-44-55', 'vmlinuz');

    expect(set).toHaveBeenCalledTimes(1);
    const [key, value, ttl, jobId] = set.mock.calls[0] ?? [];
    expect(key).toBe('discovery:fetch:00:11:22:33:44:55');
    expect(ttl).toBe(86_400);
    expect(jobId).toBe('job-7');
    const parsed: unknown = JSON.parse(String(value));
    expect(parsed).toEqual({ atMs: expect.any(Number), file: 'vmlinuz' });
    if (typeof parsed !== 'object' || parsed === null || !('atMs' in parsed)) throw new Error('no atMs');
    expect(parsed.atMs).toBeGreaterThanOrEqual(before);
  });
});

describe('buildDiscoveryIsoRecorder', () => {
  it('resolves the device through the plan and writes discovery:iso:<deviceId>', async () => {
    const set = vi.fn(async (_key: string, _value: string, _ttl?: number, _jobId?: string) => 'OK');
    const getPlan = vi.fn(async () => plan('dev-1'));

    await buildDiscoveryIsoRecorder({ set }, () => ({ getPlan }))('job-7');

    expect(getPlan).toHaveBeenCalledWith('job-7');
    const [key, value, ttl, jobId] = set.mock.calls[0] ?? [];
    expect(key).toBe('discovery:iso:dev-1');
    expect(ttl).toBe(86_400);
    expect(jobId).toBe('job-7');
    expect(JSON.parse(String(value))).toEqual({ atMs: expect.any(Number) });
  });

  it('writes nothing when the plan is unknown or no plan reader is bound', async () => {
    const set = vi.fn(async () => 'OK');

    await buildDiscoveryIsoRecorder({ set }, () => ({ getPlan: async () => null }))('job-7');
    await buildDiscoveryIsoRecorder({ set }, () => null)('job-7');

    expect(set).not.toHaveBeenCalled();
  });
});
