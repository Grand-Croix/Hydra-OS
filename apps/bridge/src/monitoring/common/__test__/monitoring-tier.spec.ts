import { describe, expect, it } from 'vitest';

import { MonitoringTierTracker } from '../monitoring-tier';

const T0 = 1_000_000;

function feed(
  tracker: MonitoringTierTracker,
  id: string,
  outcome: Parameters<MonitoringTierTracker['record']>[1],
  n: number,
): void {
  for (let i = 0; i < n; i++) tracker.record(id, outcome, T0);
}

describe('MonitoringTierTracker', () => {
  it('starts every device at full', () => {
    expect(new MonitoringTierTracker().tierOf('dev', T0)).toBe('full');
  });

  it('degrades after two consecutive failures of any kind', () => {
    const t = new MonitoringTierTracker();
    t.record('dev', 'not_found', T0);
    expect(t.tierOf('dev', T0)).toBe('full');
    t.record('dev', 'not_found', T0);
    expect(t.tierOf('dev', T0)).toBe('degraded');
  });

  it('escalates to unauthorized after repeated auth rejects', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'auth_reject', 3);
    expect(t.tierOf('dev', T0)).toBe('unauthorized');
  });

  it('escalates to suspended after repeated timeouts', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    expect(t.tierOf('dev', T0)).toBe('suspended');
  });

  it('never de-escalates on a less severe failure', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    t.record('dev', 'auth_reject', T0);
    expect(t.tierOf('dev', T0)).toBe('suspended');
  });

  it('recovers to full after a run of successes', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'auth_reject', 3);
    feed(t, 'dev', 'success', 3);
    expect(t.tierOf('dev', T0)).toBe('full');
  });

  it('half-opens one tier after the cooldown with no new failures', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    expect(t.tierOf('dev', T0)).toBe('suspended');
    expect(t.tierOf('dev', T0 + 300_000)).toBe('unauthorized');
    expect(t.tierOf('dev', T0 + 600_000)).toBe('degraded');
    expect(t.tierOf('dev', T0 + 900_000)).toBe('full');
  });
});
