import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { pickPreferredHandle, type PickHandleCandidate } from '../connection-registry.service';

interface CorpusHandle {
  cancelled: boolean;
  last_enqueue_timeout_at: number | null;
}

interface PickVector {
  name: string;
  input: { handles: CorpusHandle[]; now: number; recent_timeout_window_s: number };
  expected: { picked_index: number | null };
}

interface SessionPickOrderCorpus {
  version: string;
  vectors: PickVector[];
}

const corpus = loadCorpus<SessionPickOrderCorpus>({
  name: 'session-pick-order-v1',
  sha256: '3fed92f4fac04fe3d73e482d9ad22af9423b66398752d0ff7eb914bcc61ae6dc',
  minVectors: { vectors: 36 },
});

const PICK_NEWEST_FIRST_OVERRIDES: Readonly<Record<string, number>> = {
  two_fresh_picks_first_fifo: 1,
  three_fresh_picks_first_fifo: 2,
  all_stale_fallback_first: 2,
  timeout_exactly_at_window_counts_fresh: 1,
  timeout_just_outside_window_fresh: 1,
  window_zero_treats_all_timeouts_as_fresh: 1,
  window_zero_picks_first_regardless: 1,
  five_handles_first_fresh_wins: 3,
  five_handles_all_stale_fallback_first: 4,
  prod_dual_session_both_fresh_picks_fifo_first: 1,
  prod_halfopen_then_healthy_picks_healthy: 1,
};

const NOW = 100;
const WINDOW = 10;

function candidates(handles: readonly CorpusHandle[]): PickHandleCandidate[] {
  return handles.map((h, index) => ({
    cancelled: h.cancelled,
    lastEnqueueTimeoutAt: h.last_enqueue_timeout_at,
    connectedAt: index,
  }));
}

function pickIndex(handles: readonly PickHandleCandidate[], now = NOW, window = WINDOW): number | null {
  const picked = pickPreferredHandle(handles, now, window);
  return picked === null ? null : handles.indexOf(picked);
}

function handle(lastEnqueueTimeoutAt: number | null, connectedAt: number, cancelled = false): PickHandleCandidate {
  return { cancelled, lastEnqueueTimeoutAt, connectedAt };
}

function tsExpected(v: PickVector): number | null {
  return PICK_NEWEST_FIRST_OVERRIDES[v.name] ?? v.expected.picked_index;
}

const vectorsByName = new Map(corpus.vectors.map((v) => [v.name, v]));

describe('session-pick-order-v1 corpus shape', () => {
  it('corpus keeps a zero-handle vector and it picks nothing', () => {
    const zero = corpus.vectors.filter((v) => v.input.handles.length === 0);
    expect(zero.length).toBeGreaterThanOrEqual(1);
    for (const v of zero) expect(tsExpected(v)).toBeNull();
  });

  it('corpus keeps an all-cancelled vector and it picks nothing', () => {
    const allCancelled = corpus.vectors.filter(
      (v) => v.input.handles.length > 0 && v.input.handles.every((h) => h.cancelled),
    );
    expect(allCancelled.length).toBeGreaterThanOrEqual(1);
    for (const v of allCancelled) expect(tsExpected(v)).toBeNull();
  });

  it('corpus keeps a vector where TS falls back to a recently timed-out handle', () => {
    const fallback = corpus.vectors.filter((v) => {
      const index = tsExpected(v);
      if (index === null) return false;
      const t = v.input.handles[index].last_enqueue_timeout_at;
      return t !== null && v.input.now - t < v.input.recent_timeout_window_s;
    });
    expect(fallback.length).toBeGreaterThanOrEqual(1);
  });

  it('corpus keeps a stale-then-fresh vector and the fresh handle wins', () => {
    const v = vectorsByName.get('stale_then_fresh_picks_fresh');
    expect(v).toBeDefined();
    expect(v!.input.handles[0].last_enqueue_timeout_at).not.toBeNull();
    expect(v!.input.handles[1].last_enqueue_timeout_at).toBeNull();
    expect(tsExpected(v!)).toBe(1);
  });
});

describe('session-pick-order-v1 replay against pickPreferredHandle', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    expect(pickIndex(candidates(v.input.handles), v.input.now, v.input.recent_timeout_window_s)).toBe(tsExpected(v));
  });

  it('every newest-first override names a corpus vector', () => {
    for (const name of Object.keys(PICK_NEWEST_FIRST_OVERRIDES)) expect(vectorsByName.has(name)).toBe(true);
  });

  it('every newest-first override differs from the Python FIFO expectation', () => {
    for (const [name, index] of Object.entries(PICK_NEWEST_FIRST_OVERRIDES)) {
      expect(vectorsByName.get(name)?.expected.picked_index).not.toBe(index);
    }
  });
});

describe('pickPreferredHandle', () => {
  it('returns null for zero handles', () => {
    expect(pickIndex([])).toBeNull();
  });

  it('picks a single fresh handle', () => {
    expect(pickIndex([handle(null, 0)])).toBe(0);
  });

  it('never returns a cancelled handle even when it is the only one', () => {
    expect(pickIndex([handle(null, 0, true)])).toBeNull();
  });

  it('falls back to a single recently timed-out handle rather than returning null', () => {
    expect(pickIndex([handle(95, 0)])).toBe(0);
  });

  it('prefers the fresh handle over a recently timed-out one whether the stale one is older or newer', () => {
    expect(pickIndex([handle(95, 0), handle(null, 1)])).toBe(1);
    expect(pickIndex([handle(null, 0), handle(95, 1)])).toBe(0);
  });

  it('picks the newest of several fresh handles so dispatch follows the session opened after a reboot', () => {
    expect(pickIndex([handle(null, 0), handle(null, 1), handle(null, 2)])).toBe(2);
  });

  it('skips a cancelled newest handle and a cancelled oldest handle', () => {
    expect(pickIndex([handle(null, 0, true), handle(null, 1)])).toBe(1);
    expect(pickIndex([handle(null, 0), handle(null, 1, true)])).toBe(0);
  });

  it('returns null when every handle is cancelled, including stale ones', () => {
    expect(pickIndex([handle(null, 0, true), handle(95, 1, true), handle(null, 2, true)])).toBeNull();
  });

  it('falls back to the newest handle when every handle recently timed out', () => {
    expect(pickIndex([handle(95, 0), handle(95, 1)])).toBe(1);
  });

  it('fallback skips cancelled handles and returns the stale live one', () => {
    expect(pickIndex([handle(95, 0), handle(95, 1, true)])).toBe(0);
  });

  it('treats a timeout exactly one window old as fresh because the comparison is strict', () => {
    expect(pickIndex([handle(null, 0), handle(90, 1)])).toBe(1);
    expect(pickIndex([handle(90, 0)])).toBe(0);
  });

  it('demotes a newer handle whose timeout is just inside the window', () => {
    expect(pickIndex([handle(null, 0), handle(90.1, 1)])).toBe(0);
  });

  it('a zero window never demotes a past timeout', () => {
    expect(pickIndex([handle(null, 0), handle(95, 1)], NOW, 0)).toBe(1);
  });

  it('treats a future timeout from clock skew as recent', () => {
    expect(pickIndex([handle(null, 0), handle(150, 1)])).toBe(0);
  });

  it('a null timeout is fresh even under a huge window', () => {
    expect(pickIndex([handle(null, 0)], 1e9, 1e12)).toBe(0);
    expect(pickIndex([handle(null, 0), handle(0, 1)], 1e9, 1e12)).toBe(0);
  });

  it('orders by connectedAt, not by array position', () => {
    expect(pickIndex([handle(null, 1), handle(null, 5), handle(null, 3)])).toBe(1);
  });
});
