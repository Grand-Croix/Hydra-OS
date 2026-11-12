import { describe, expect, it } from 'vitest';

import { MonitoringTierTracker, classifyRedfishStatus } from '../monitoring-tier';

const T0 = 1_000_000;
const COOLDOWN_MS = 300_000;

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
    expect(new MonitoringTierTracker().tierOf('dev', T0, COOLDOWN_MS)).toBe('full');
  });

  it('knows a device only once an outcome other than a 404 is recorded, so its state can show as unknown until then', () => {
    const t = new MonitoringTierTracker();
    t.record('dev', 'not_found', T0);
    expect(t.has('dev')).toBe(false);
    t.record('dev', 'success', T0);
    expect(t.has('dev')).toBe(true);
  });

  it('degrades after two consecutive failures of any kind', () => {
    const t = new MonitoringTierTracker();
    t.record('dev', 'auth_reject', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('full');
    t.record('dev', 'unreachable', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('degraded');
  });

  it('ignores 404s from optional sensors the BMC model does not expose', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'not_found', 10);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('full');
  });

  it('does not let 404s break up a run of timeouts', () => {
    const t = new MonitoringTierTracker();
    for (let i = 0; i < 3; i++) {
      t.record('dev', 'unreachable', T0);
      t.record('dev', 'not_found', T0);
    }
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('suspended');
  });

  it('does not suspend on a mixed run that ends in one timeout', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'auth_reject', 2);
    t.record('dev', 'unreachable', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('degraded');
  });

  it('escalates to unauthorized after repeated auth rejects', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'auth_reject', 3);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('unauthorized');
  });

  it('escalates to suspended after repeated timeouts', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('suspended');
  });

  it('never de-escalates on a less severe failure', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    t.record('dev', 'auth_reject', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('suspended');
  });

  it('recovers to full after a run of successes', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'auth_reject', 3);
    feed(t, 'dev', 'success', 3);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('full');
  });

  it('half-opens one tier after the cooldown with no new failures', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('suspended');
    expect(t.tierOf('dev', T0 + 300_000, COOLDOWN_MS)).toBe('unauthorized');
    expect(t.tierOf('dev', T0 + 600_000, COOLDOWN_MS)).toBe('degraded');
    expect(t.tierOf('dev', T0 + 900_000, COOLDOWN_MS)).toBe('full');
  });

  it('half-opens on the cooldown the caller passes, so a zone can retry throttled devices sooner', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    expect(t.tierOf('dev', T0 + 59_000, 60_000)).toBe('suspended');
    expect(t.tierOf('dev', T0 + 60_000, 60_000)).toBe('unauthorized');
  });

  it('reads its thresholds on every outcome, so a zone can make throttling stricter without a restart', () => {
    let thresholds = { degradeAfter: 2, unauthorizedAfter: 3, suspendAfter: 3, recoverSuccesses: 3 };
    const t = new MonitoringTierTracker(() => thresholds);
    t.record('dev', 'unreachable', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('full');
    thresholds = { degradeAfter: 1, unauthorizedAfter: 1, suspendAfter: 1, recoverSuccesses: 1 };
    t.record('dev', 'unreachable', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('suspended');
    t.record('dev', 'success', T0);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('full');
  });

  it('restarts a run of timeouts after a success, so two short outages do not add up to a suspend', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 2);
    t.record('dev', 'success', T0);
    feed(t, 'dev', 'unreachable', 2);
    expect(t.tierOf('dev', T0, COOLDOWN_MS)).toBe('degraded');
  });

  it('restarts the run after a half-open step-down, so one more timeout does not re-suspend at once', () => {
    const t = new MonitoringTierTracker();
    feed(t, 'dev', 'unreachable', 3);
    expect(t.tierOf('dev', T0 + 300_000, COOLDOWN_MS)).toBe('unauthorized');
    t.record('dev', 'unreachable', T0 + 300_000);
    expect(t.tierOf('dev', T0 + 300_000, COOLDOWN_MS)).toBe('unauthorized');
  });
});

describe('classifyRedfishStatus', () => {
  it.each([
    [200, 'success'],
    [204, 'success'],
    [301, 'unreachable'],
    [401, 'auth_reject'],
    [403, 'auth_reject'],
    [404, 'not_found'],
    [500, 'unreachable'],
  ])('maps http %i to %s so the tier tracker only escalates auth on real rejections', (status, outcome) => {
    expect(classifyRedfishStatus(status)).toBe(outcome);
  });
});
