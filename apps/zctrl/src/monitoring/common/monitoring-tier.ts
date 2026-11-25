import { DEFAULT_TIER_THRESHOLDS, MonitoringTierTracker, type TierThresholds } from '@repo/monitoring-common';

export {
  MonitoringTierTracker,
  moreSevereTier,
  type MonitoringOutcome,
  type MonitoringTier,
} from '@repo/monitoring-common';

let tracker: MonitoringTierTracker | null = null;
let thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS;

export function getMonitoringTierTracker(): MonitoringTierTracker {
  if (tracker === null) tracker = new MonitoringTierTracker(() => thresholds);
  return tracker;
}

// the publisher owns the zone config, so it pushes the resolved thresholds here each tick
export function setMonitoringTierThresholds(next: TierThresholds): void {
  thresholds = next;
}

export function resetMonitoringTierTrackerForTests(): void {
  tracker = null;
  thresholds = DEFAULT_TIER_THRESHOLDS;
}
