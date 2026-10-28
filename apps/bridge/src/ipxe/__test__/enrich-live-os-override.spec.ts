import { describe, expect, it, vi } from 'vitest';

import { enrichLiveOs } from '../../common/redis/redis-keys';
import { makePlan } from '../../saga-framework/__test__/saga-harness';
import { JobStatus } from '../../saga-framework/state.types';

import { enrichLiveOsOverrideLookup } from '../enrich-live-os-override';

const MAC = 'aa:bb:cc:dd:ee:ff';
const STORED = JSON.stringify({ liveOs: 'brokkr-live-light', planId: 'plan-7' });

function cache(raw: string | null) {
  return { get: vi.fn(async () => raw) };
}

function plans(status: JobStatus | null) {
  const getPlan = vi.fn(async () => (status === null ? null : makePlan([], { plan_id: 'plan-7', status })));
  return { reader: () => ({ getPlan }), getPlan };
}

describe('enrichLiveOsOverrideLookup', () => {
  it.each([JobStatus.PENDING, JobStatus.RUNNING, JobStatus.BLOCKED])(
    'returns the live OS while the enrich plan that wrote it is %s',
    async (status) => {
      const store = cache(STORED);
      const { reader, getPlan } = plans(status);

      await expect(enrichLiveOsOverrideLookup(store, reader)(MAC, 'job-1')).resolves.toBe('brokkr-live-light');

      expect(store.get).toHaveBeenCalledWith(enrichLiveOs(MAC), 'job-1');
      expect(getPlan).toHaveBeenCalledWith('plan-7');
    },
  );

  it.each([JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.CANCELLED])(
    'ignores the override once the enrich plan that wrote it is %s',
    async (status) => {
      await expect(enrichLiveOsOverrideLookup(cache(STORED), plans(status).reader)(MAC, 'job-1')).resolves.toBeNull();
    },
  );

  it('ignores the override when the enrich plan that wrote it is missing', async () => {
    await expect(enrichLiveOsOverrideLookup(cache(STORED), plans(null).reader)(MAC, 'job-1')).resolves.toBeNull();
    await expect(enrichLiveOsOverrideLookup(cache(STORED), () => null)(MAC, 'job-1')).resolves.toBeNull();
  });

  it('reads no plan when no override is stored', async () => {
    const { reader, getPlan } = plans(JobStatus.RUNNING);

    await expect(enrichLiveOsOverrideLookup(cache(null), reader)(MAC, 'job-1')).resolves.toBeNull();

    expect(getPlan).not.toHaveBeenCalled();
  });

  it.each([
    ['a bare slug', 'brokkr-live-light'],
    ['an unknown live OS', JSON.stringify({ liveOs: 'ubuntu-rescue-os', planId: 'plan-7' })],
    ['no plan id', JSON.stringify({ liveOs: 'brokkr-live-light' })],
  ])('rejects a stored value with %s', async (_label, raw) => {
    const { reader, getPlan } = plans(JobStatus.RUNNING);

    await expect(enrichLiveOsOverrideLookup(cache(raw), reader)(MAC, 'job-1')).rejects.toThrow();

    expect(getPlan).not.toHaveBeenCalled();
  });

  it('rejects when the plan lookup fails', async () => {
    const reader = () => ({
      getPlan: async () => {
        throw new Error('redis away');
      },
    });

    await expect(enrichLiveOsOverrideLookup(cache(STORED), reader)(MAC, 'job-1')).rejects.toThrow('redis away');
  });
});
