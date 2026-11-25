import { afterEach, describe, expect, it, vi } from 'vitest';

import { activeResourceTypes, armShutdownWatchdog, summarizeActiveResources } from '../active-resources';

describe('activeResourceTypes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the live resource kinds from the Node process', () => {
    const timer = setInterval(() => undefined, 60_000);
    try {
      expect(activeResourceTypes()).toContain('Timeout');
    } finally {
      clearInterval(timer);
    }
  });

  it('returns no resources where there is no Node process (browser bundles)', () => {
    vi.stubGlobal('process', undefined);
    expect(activeResourceTypes()).toEqual([]);
  });

  it('returns no resources on a runtime without getActiveResourcesInfo', () => {
    vi.stubGlobal('process', {});
    expect(activeResourceTypes()).toEqual([]);
  });
});

describe('summarizeActiveResources', () => {
  it('tallies resource kinds in sorted order', () => {
    expect(summarizeActiveResources(['Timeout', 'TCPSocketWrap', 'PipeWrap', 'Timeout'])).toBe(
      'resources[4]: PipeWrap=1 TCPSocketWrap=1 Timeout=2',
    );
  });

  it('reports an empty census as none', () => {
    expect(summarizeActiveResources([])).toBe('resources[0]: none');
  });

  it('defaults to the live process census', () => {
    const timer = setInterval(() => undefined, 60_000);
    try {
      expect(summarizeActiveResources()).toMatch(/^resources\[\d+\]: .*Timeout=\d/);
    } finally {
      clearInterval(timer);
    }
  });
});

describe('armShutdownWatchdog', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports and exits 0 once the deadline passes', () => {
    vi.useFakeTimers();
    const onDeadline = vi.fn();
    const exit = vi.fn();

    armShutdownWatchdog({ deadlineMs: 5_000, onDeadline, exit });
    vi.advanceTimersByTime(4_999);
    expect(onDeadline).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onDeadline).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(onDeadline.mock.invocationCallOrder[0]).toBeLessThan(exit.mock.invocationCallOrder[0] ?? 0);
  });

  it('does not hold the event loop open', () => {
    const unref = vi.fn();
    const realSetTimeout = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: () => void, ms?: number) => {
      const handle = realSetTimeout(cb, ms);
      clearTimeout(handle);
      return Object.assign(handle, { unref });
    }) as unknown as typeof setTimeout);

    armShutdownWatchdog({ deadlineMs: 5_000, onDeadline: vi.fn(), exit: vi.fn() });

    expect(spy).toHaveBeenCalledWith(expect.any(Function), 5_000);
    expect(unref).toHaveBeenCalledTimes(1);
  });

  it('tolerates a numeric browser timer handle', () => {
    vi.spyOn(globalThis, 'setTimeout').mockImplementation((() => 1) as unknown as typeof setTimeout);

    expect(() => armShutdownWatchdog({ deadlineMs: 5_000, onDeadline: vi.fn(), exit: vi.fn() })).not.toThrow();
  });
});
