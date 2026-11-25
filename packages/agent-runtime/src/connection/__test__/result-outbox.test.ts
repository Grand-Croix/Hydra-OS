import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { WorkResponse } from '@repo/zctrl-agent-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createResultOutbox } from '../result-outbox';

let dir: string;

beforeEach(async () => {
  dir = join(await mkdtemp(join(tmpdir(), 'result-outbox-')), 'outbox');
});

afterEach(async () => {
  await rm(join(dir, '..'), { recursive: true, force: true });
});

// WorkId only admits UUIDs or "{job}:{operation}" composites; unparseable entries are dropped.
function response(job: string): WorkResponse {
  return {
    type: 'work.response',
    work_id: `${job}:setup.deliverNetworkConfig`,
    status: 'success',
    output: { ok: true },
  };
}

describe('createResultOutbox', () => {
  it('persists a result and replays it on flush, removing it once delivered', async () => {
    const outbox = createResultOutbox(dir);
    await outbox.enqueue(response('job-1'));
    expect(await outbox.list()).toHaveLength(1);

    const deliver = vi.fn().mockResolvedValue(undefined);
    expect(await outbox.flush(deliver)).toBe(1);
    expect(deliver).toHaveBeenCalledWith(response('job-1'));
    expect(await outbox.list()).toHaveLength(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps an entry parked when delivery fails and retries it on the next flush', async () => {
    const outbox = createResultOutbox(dir);
    await outbox.enqueue(response('w-1'));
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error('zone controller unreachable'))
      .mockResolvedValue(undefined);

    expect(await outbox.flush(deliver)).toBe(0);
    expect(await outbox.list()).toHaveLength(1);
    expect(await outbox.flush(deliver)).toBe(1);
    expect(await outbox.list()).toHaveLength(0);
  });

  it('replays entries oldest first and overwrites a re-enqueued work_id', async () => {
    let clock = 1_000;
    const outbox = createResultOutbox(dir, { now: () => clock });
    await outbox.enqueue(response('w-late'));
    clock = 500;
    await outbox.enqueue(response('w-early'));
    clock = 2_000;
    await outbox.enqueue({ ...response('w-late'), output: { ok: false } });

    const seen: WorkResponse[] = [];
    await outbox.flush(async (r) => {
      seen.push(r);
    });
    expect(seen.map((r) => r.work_id)).toEqual([response('w-early').work_id, response('w-late').work_id]);
    expect(seen[1]?.output).toEqual({ ok: false });
  });

  it('drops expired and unreadable entries without delivering them', async () => {
    let clock = 0;
    const outbox = createResultOutbox(dir, { now: () => clock, maxAgeMs: 1_000 });
    await outbox.enqueue(response('w-old'));
    await writeFile(join(dir, 'garbage.json'), '{not json');
    clock = 5_000;
    await outbox.enqueue(response('w-fresh'));

    const deliver = vi.fn().mockResolvedValue(undefined);
    expect(await outbox.flush(deliver)).toBe(1);
    expect(deliver.mock.calls.map((c) => (c[0] as WorkResponse).work_id)).toEqual([response('w-fresh').work_id]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('flushes nothing when the directory was never created', async () => {
    const outbox = createResultOutbox(dir);
    expect(await outbox.flush(vi.fn())).toBe(0);
  });

  it('serialises concurrent flushes so a result is delivered once', async () => {
    const outbox = createResultOutbox(dir);
    await outbox.enqueue(response('w-1'));
    const deliver = vi.fn().mockResolvedValue(undefined);
    const [a, b] = await Promise.all([outbox.flush(deliver), outbox.flush(deliver)]);
    expect([a, b]).toEqual([1, 1]);
    expect(deliver).toHaveBeenCalledTimes(1);
  });
});
