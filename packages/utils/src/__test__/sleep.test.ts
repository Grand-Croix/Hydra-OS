// Pins sleep(ms, signal?): plain delay without a signal, rejection with the abort reason, and no
// timer or abort listener left behind on any path. Uses fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sleep } from '../sleep';

function track(promise: Promise<void>): { settled: () => 'pending' | 'resolved' | 'rejected'; error: () => unknown } {
  let state: 'pending' | 'resolved' | 'rejected' = 'pending';
  let reason: unknown;
  promise.then(
    () => {
      state = 'resolved';
    },
    (error: unknown) => {
      state = 'rejected';
      reason = error;
    },
  );
  return { settled: () => state, error: () => reason };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('sleep without a signal', () => {
  it('resolves only once the delay has elapsed', async () => {
    const result = track(sleep(100));

    await vi.advanceTimersByTimeAsync(99);
    expect(result.settled()).toBe('pending');

    await vi.advanceTimersByTimeAsync(1);
    expect(result.settled()).toBe('resolved');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('sleep with a signal', () => {
  it('resolves after the delay and removes its abort listener', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const result = track(sleep(50, controller.signal));

    await vi.advanceTimersByTimeAsync(50);

    expect(result.settled()).toBe('resolved');
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);

    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(result.settled()).toBe('resolved');
  });

  it('rejects at once with the reason when the signal is already aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('cancelled before start');
    controller.abort(reason);
    const add = vi.spyOn(controller.signal, 'addEventListener');

    const result = track(sleep(1_000, controller.signal));
    await vi.advanceTimersByTimeAsync(0);

    expect(result.settled()).toBe('rejected');
    expect(result.error()).toBe(reason);
    expect(add).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with the reason when aborted mid-wait and clears its timer', async () => {
    const controller = new AbortController();
    const reason = new Error('shutdown');
    const result = track(sleep(1_000, controller.signal));

    await vi.advanceTimersByTimeAsync(400);
    expect(result.settled()).toBe('pending');
    expect(vi.getTimerCount()).toBe(1);

    controller.abort(reason);
    await vi.advanceTimersByTimeAsync(0);

    expect(result.settled()).toBe('rejected');
    expect(result.error()).toBe(reason);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(result.settled()).toBe('rejected');
  });

  it('rejects with the default AbortError when aborted without a reason', async () => {
    const controller = new AbortController();
    const pending = sleep(1_000, controller.signal);

    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps independent sleeps on one signal independent until it aborts', async () => {
    const controller = new AbortController();
    const short = track(sleep(10, controller.signal));
    const long = track(sleep(100, controller.signal));

    await vi.advanceTimersByTimeAsync(10);
    expect(short.settled()).toBe('resolved');
    expect(long.settled()).toBe('pending');

    controller.abort(new Error('stop'));
    await vi.advanceTimersByTimeAsync(0);

    expect(short.settled()).toBe('resolved');
    expect(long.settled()).toBe('rejected');
    expect(vi.getTimerCount()).toBe(0);
  });
});
