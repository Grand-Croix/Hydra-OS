import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { NetrisClusterBatcher } from '../netris-cluster-batcher';

type Apply = (changes: number[]) => Promise<void>;

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('NetrisClusterBatcher', () => {
  const logger = { warn: vi.fn() };
  let withClusterLock: Mock;
  let batcher: NetrisClusterBatcher<number>;

  beforeEach(() => {
    vi.clearAllMocks();
    withClusterLock = vi.fn(async (_key: string, fn: () => Promise<void>) => fn());
    batcher = new NetrisClusterBatcher<number>(withClusterLock, logger);
  });

  it('applies the changes queued behind an in-flight write in one later write', async () => {
    const gate = deferred();
    const apply = vi.fn<Apply>(async () => undefined).mockImplementationOnce(() => gate.promise);

    const first = batcher.submit('lock-a', 1, apply);
    const queued = [2, 3, 4].map((id) => batcher.submit('lock-a', id, apply));
    gate.resolve();
    await Promise.all([first, ...queued]);

    expect(apply.mock.calls.map(([changes]) => changes)).toEqual([[1], [2, 3, 4]]);
    expect(withClusterLock).toHaveBeenCalledTimes(2);
    expect(withClusterLock).toHaveBeenCalledWith('lock-a', expect.any(Function));
  });

  it('applies each change on its own when a batched write fails, rejecting only the change that fails alone', async () => {
    const gate = deferred();
    const apply = vi
      .fn<Apply>(async (changes) => {
        if (changes.length > 1) throw new Error('batch failed');
        if (changes[0] === 3) throw new Error('server 3 failed');
      })
      .mockImplementationOnce(() => gate.promise);

    const first = batcher.submit('lock-a', 1, apply);
    const queued = Promise.allSettled([2, 3, 4].map((id) => batcher.submit('lock-a', id, apply)));
    gate.resolve();
    await first;

    expect((await queued).map((outcome) => outcome.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(apply.mock.calls.map(([changes]) => changes)).toEqual([[1], [2, 3, 4], [2], [3], [4]]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('3 changes failed'));
  });

  it('rejects a change written alone with the error from its write', async () => {
    const apply = vi.fn<Apply>(async () => {
      throw new Error('netris down');
    });

    await expect(batcher.submit('lock-a', 1, apply)).rejects.toThrow('netris down');
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('does not hold one cluster behind another cluster in flight', async () => {
    const gate = deferred();
    const apply = vi.fn<Apply>(async () => undefined).mockImplementationOnce(() => gate.promise);

    const blocked = batcher.submit('lock-a', 1, apply);
    await batcher.submit('lock-b', 2, apply);

    expect(apply.mock.calls.map(([changes]) => changes)).toEqual([[1], [2]]);
    gate.resolve();
    await blocked;
  });

  it('starts a new batch after a cluster queue drains', async () => {
    const apply = vi.fn<Apply>(async () => undefined);

    await batcher.submit('lock-a', 1, apply);
    await batcher.submit('lock-a', 2, apply);

    expect(apply.mock.calls.map(([changes]) => changes)).toEqual([[1], [2]]);
  });
});
