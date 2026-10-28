import { describe, expect, it } from 'vitest';

import { AsyncSemaphore } from '../async-semaphore';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('AsyncSemaphore', () => {
  it('rejects a negative or non-integer permit count', () => {
    expect(() => new AsyncSemaphore(-1)).toThrow();
    expect(() => new AsyncSemaphore(1.5)).toThrow();
  });

  it('never runs more than `permits` bodies at once', async () => {
    const sem = new AsyncSemaphore(2);
    let active = 0;
    let maxConcurrent = 0;

    await Promise.all(
      Array.from({ length: 10 }, () =>
        sem.run(async () => {
          active += 1;
          maxConcurrent = Math.max(maxConcurrent, active);
          await Promise.resolve();
          active -= 1;
        }),
      ),
    );

    expect(maxConcurrent).toBe(2);
  });

  it('releases waiters in arrival order', async () => {
    const sem = new AsyncSemaphore(1);
    const order: number[] = [];
    const gate = deferred();

    const first = sem.run(async () => {
      order.push(1);
      await gate.promise;
    });
    const second = sem.run(async () => {
      order.push(2);
    });
    const third = sem.run(async () => {
      order.push(3);
    });

    await Promise.resolve();
    expect(order).toEqual([1]);

    gate.resolve();
    await Promise.all([first, second, third]);
    expect(order).toEqual([1, 2, 3]);
  });

  it('releases the permit even when a body throws', async () => {
    const sem = new AsyncSemaphore(1);
    await expect(sem.run(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(sem.run(async () => 'recovered')).resolves.toBe('recovered');
  });
});
