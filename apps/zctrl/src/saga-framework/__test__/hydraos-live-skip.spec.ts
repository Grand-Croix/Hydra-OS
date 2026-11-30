import { describe, expect, it } from 'vitest';

import { skipIfHydraOsLiveReady } from '../hydraos-live-skip';
import type { SagaContext } from '../saga.types';

function makeCtx(overrides: Partial<SagaContext> = {}): SagaContext {
  return {
    planId: 'plan-1',
    stepName: 'wait_for_brokkr_live',
    deviceId: 'device-1',
    payload: {},
    jobId: 'job-1',
    attempt: 1,
    metadata: {},
    stepResults: {},
    ...overrides,
  };
}

describe('skipIfHydraOsLiveReady', () => {
  it('returns null (do not skip) when the saga was rewound', () => {
    const ctx = makeCtx({ metadata: { rewound: true }, stepResults: { brokkr_live_check: { ready: true } } });
    expect(skipIfHydraOsLiveReady(ctx)).toBeNull();
  });

  it('returns null (do not skip) when deploy_os ran', () => {
    const ctx = makeCtx({ stepResults: { deploy_os: { done: true }, brokkr_live_check: { ready: true } } });
    expect(skipIfHydraOsLiveReady(ctx)).toBeNull();
  });

  it('returns a skip result when brokkr_live_check.ready is truthy', () => {
    const ctx = makeCtx({ stepResults: { brokkr_live_check: { ready: true } } });
    expect(skipIfHydraOsLiveReady(ctx)).toEqual({ skipped: true, reason: 'Hydra OS Live already running' });
  });

  it('returns null when brokkr_live_check.ready is falsy', () => {
    const ctx = makeCtx({ stepResults: { brokkr_live_check: { ready: false } } });
    expect(skipIfHydraOsLiveReady(ctx)).toBeNull();
  });

  it('returns null when brokkr_live_check is absent', () => {
    expect(skipIfHydraOsLiveReady(makeCtx())).toBeNull();
  });

  it('throws when brokkr_live_check is a string (malformed internal state)', () => {
    const ctx = makeCtx({ stepResults: { brokkr_live_check: 'ready' } });
    expect(() => skipIfHydraOsLiveReady(ctx)).toThrow(TypeError);
  });

  it('throws when brokkr_live_check is an array (malformed internal state)', () => {
    const ctx = makeCtx({ stepResults: { brokkr_live_check: [] } });
    expect(() => skipIfHydraOsLiveReady(ctx)).toThrow(TypeError);
  });
});
