// ordered least to most severe
export const MONITORING_TIERS = ['full', 'degraded', 'unauthorized', 'suspended'] as const;
export type MonitoringTier = (typeof MONITORING_TIERS)[number];
export type MonitoringOutcome = 'success' | 'auth_reject' | 'not_found' | 'unreachable';

const SEVERITY: Record<MonitoringTier, number> = { full: 0, degraded: 1, unauthorized: 2, suspended: 3 };

export function classifyRedfishStatus(status: number): MonitoringOutcome {
  if (status >= 200 && status < 300) return 'success';
  if (status === 401 || status === 403) return 'auth_reject';
  if (status === 404) return 'not_found';
  return 'unreachable';
}

export function moreSevereTier(a: MonitoringTier, b: MonitoringTier): MonitoringTier {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

function stepDown(tier: MonitoringTier): MonitoringTier {
  return MONITORING_TIERS[Math.max(0, SEVERITY[tier] - 1)] ?? 'full';
}

export interface TierThresholds {
  readonly degradeAfter: number;
  readonly unauthorizedAfter: number;
  readonly suspendAfter: number;
  readonly recoverSuccesses: number;
}

export const DEFAULT_TIER_THRESHOLDS: TierThresholds = {
  degradeAfter: 2,
  unauthorizedAfter: 3,
  suspendAfter: 3,
  recoverSuccesses: 3,
};

interface DeviceState {
  tier: MonitoringTier;
  failStreak: number;
  // consecutive failures of lastFailure's kind; escalation past degraded needs a run of one kind
  kindStreak: number;
  lastFailure: MonitoringOutcome | null;
  successStreak: number;
  lastFailureAt: number;
}

// Per-device throttle from live OOB-proxy outcomes; a demoted device stops being scraped, so it
// recovers via a cooldown half-open step-down (retry) rather than waiting for a success it can't emit.
export class MonitoringTierTracker {
  private readonly state = new Map<string, DeviceState>();

  // read per outcome so a zone change applies without a restart
  constructor(private readonly thresholds: () => TierThresholds = () => DEFAULT_TIER_THRESHOLDS) {}

  record(deviceId: string, outcome: MonitoringOutcome, now: number): void {
    // a 404 proves the BMC answered and authenticated; plans probe optional sensors that some models lack
    if (outcome === 'not_found') return;
    const s = this.state.get(deviceId) ?? {
      tier: 'full',
      failStreak: 0,
      kindStreak: 0,
      lastFailure: null,
      successStreak: 0,
      lastFailureAt: 0,
    };
    if (outcome === 'success') {
      s.successStreak += 1;
      s.failStreak = 0;
      s.kindStreak = 0;
      s.lastFailure = null;
      if (s.successStreak >= this.thresholds().recoverSuccesses) s.tier = 'full';
    } else {
      s.failStreak += 1;
      s.kindStreak = outcome === s.lastFailure ? s.kindStreak + 1 : 1;
      s.lastFailure = outcome;
      s.successStreak = 0;
      s.lastFailureAt = now;
      s.tier = moreSevereTier(s.tier, this.tierFor(outcome, s.failStreak, s.kindStreak));
    }
    this.state.set(deviceId, s);
  }

  // false until an outcome is recorded, while tierOf still reads 'full' so collection is not held back
  has(deviceId: string): boolean {
    return this.state.has(deviceId);
  }

  tierOf(deviceId: string, now: number, halfOpenCooldownMs: number): MonitoringTier {
    const s = this.state.get(deviceId);
    if (s === undefined) return 'full';
    if (s.tier !== 'full' && now - s.lastFailureAt >= halfOpenCooldownMs) {
      s.tier = stepDown(s.tier);
      s.lastFailureAt = now;
      s.failStreak = 0;
      s.kindStreak = 0;
      s.lastFailure = null;
    }
    return s.tier;
  }

  private tierFor(outcome: MonitoringOutcome, failStreak: number, kindStreak: number): MonitoringTier {
    const { suspendAfter, unauthorizedAfter, degradeAfter } = this.thresholds();
    if (outcome === 'unreachable' && kindStreak >= suspendAfter) return 'suspended';
    if (outcome === 'auth_reject' && kindStreak >= unauthorizedAfter) return 'unauthorized';
    if (failStreak >= degradeAfter) return 'degraded';
    return 'full';
  }
}
