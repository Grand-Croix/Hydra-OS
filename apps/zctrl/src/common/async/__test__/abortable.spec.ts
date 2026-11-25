// Characterizes sleep() as a shared-helper candidate: it always resolves, never rejects, and an abort
// cuts the wait short without leaving a timer or listener behind.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveOnAbort, sleep } from '../abortable';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('sleep', () => {
  it('resolves once the delay elapses without a signal', async () => {
    let settled = false;
    const done = sleep(1000).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(settled).toBe(true);
  });

  it('resolves to undefined', async () => {
    const done = sleep(10);
    await vi.advanceTimersByTimeAsync(10);
    await expect(done).resolves.toBeUndefined();
  });

  it('resolves immediately and arms no timer when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(sleep(60_000, controller.signal)).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves early on abort and clears its timer', async () => {
    const controller = new AbortController();
    let settled = false;
    const done = sleep(60_000, controller.signal).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(false);
    controller.abort();
    await done;
    expect(settled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('detaches its abort listener when the delay elapses first', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const done = sleep(100, controller.signal);

    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('treats a zero delay as a timer tick, not a synchronous return', async () => {
    let settled = false;
    const done = sleep(0).then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(settled).toBe(true);
  });
});

describe('resolveOnAbort', () => {
  it('resolves when the promise resolves first and removes its abort listener', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');

    await expect(resolveOnAbort(Promise.resolve(), controller.signal)).resolves.toBeUndefined();

    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('resolves once the signal aborts while the promise is still pending', async () => {
    const controller = new AbortController();
    const raced = resolveOnAbort(new Promise<void>(() => {}), controller.signal);

    controller.abort();

    await expect(raced).resolves.toBeUndefined();
  });

  it('resolves at once and adds no listener when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const add = vi.spyOn(controller.signal, 'addEventListener');

    await expect(resolveOnAbort(new Promise<void>(() => {}), controller.signal)).resolves.toBeUndefined();

    expect(add).not.toHaveBeenCalled();
  });

  it('rejects with the same value when the promise rejects first and removes its abort listener', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const failure = new Error('sleep failed');

    await expect(resolveOnAbort(Promise.reject(failure), controller.signal)).rejects.toBe(failure);

    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('passes a non-Error rejection through unchanged', async () => {
    const rejection: Promise<void> = Promise.reject('boom');

    await expect(resolveOnAbort(rejection, new AbortController().signal)).rejects.toBe('boom');
  });
});
