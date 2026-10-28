export type MonitoringTier = 'full' | 'degraded' | 'unauthorized' | 'suspended';
export type MonitoringOutcome = 'success' | 'auth_reject' | 'not_found' | 'unreachable';

const SEVERITY: Record<MonitoringTier, number> = { full: 0, degraded: 1, unauthorized: 2, suspended: 3 };
const LADDER: readonly MonitoringTier[] = ['full', 'degraded', 'unauthorized', 'suspended'];

export function moreSevereTier(a: MonitoringTier, b: MonitoringTier): MonitoringTier {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

function stepDown(tier: MonitoringTier): MonitoringTier {
  return LADDER[Math.max(0, SEVERITY[tier] - 1)];
}

const DEGRADE_AFTER = 2;
const UNAUTHORIZED_AFTER = 3;
const SUSPEND_AFTER = 3;
const RECOVER_SUCCESSES = 3;
const HALF_OPEN_COOLDOWN_MS = 300_000;

interface DeviceState {
  tier: MonitoringTier;
  failStreak: number;
  successStreak: number;
  lastFailureAt: number;
}

// Per-device throttle from live OOB-proxy outcomes; a demoted device stops being scraped, so it
// recovers via a cooldown half-open step-down (retry) rather than waiting for a success it can't emit.
export class MonitoringTierTracker {
  private readonly state = new Map<string, DeviceState>();

  record(deviceId: string, outcome: MonitoringOutcome, now: number): void {
    const s = this.state.get(deviceId) ?? { tier: 'full', failStreak: 0, successStreak: 0, lastFailureAt: 0 };
    if (outcome === 'success') {
      s.successStreak += 1;
      s.failStreak = 0;
      if (s.successStreak >= RECOVER_SUCCESSES) s.tier = 'full';
    } else {
      s.failStreak += 1;
      s.successStreak = 0;
      s.lastFailureAt = now;
      s.tier = moreSevereTier(s.tier, this.tierFor(outcome, s.failStreak));
    }
    this.state.set(deviceId, s);
  }

  tierOf(deviceId: string, now: number): MonitoringTier {
    const s = this.state.get(deviceId);
    if (s === undefined) return 'full';
    if (s.tier !== 'full' && now - s.lastFailureAt >= HALF_OPEN_COOLDOWN_MS) {
      s.tier = stepDown(s.tier);
      s.lastFailureAt = now;
      s.failStreak = 0;
    }
    return s.tier;
  }

  private tierFor(outcome: MonitoringOutcome, failStreak: number): MonitoringTier {
    if (outcome === 'unreachable' && failStreak >= SUSPEND_AFTER) return 'suspended';
    if (outcome === 'auth_reject' && failStreak >= UNAUTHORIZED_AFTER) return 'unauthorized';
    if (failStreak >= DEGRADE_AFTER) return 'degraded';
    return 'full';
  }
}

let tracker: MonitoringTierTracker | null = null;

export function getMonitoringTierTracker(): MonitoringTierTracker {
  if (tracker === null) tracker = new MonitoringTierTracker();
  return tracker;
}

export function resetMonitoringTierTrackerForTests(): void {
  tracker = null;
}
