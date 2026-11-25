import type { TargetDevice, TelegrafIntervalGroup } from '@repo/monitoring-common';

export const KIND_SERVER = 'server';
export const KIND_PDU = 'pdu';

// Scrape-interval tiers; the zone controller parses TELEGRAF_INTERVAL_<TIER> and the manager renders per
// tier.
export type RenderGroup = TelegrafIntervalGroup;

// What the resolver produces per owned device: the descriptor pushed to telegraf-manager, whose schema is the
// one definition of the wire, plus a flag the manager does not read (it applies the tier itself).
export type OwnedDevice = TargetDevice & {
  // True drops the device's credentialed sensor scrapes, leaving ICMP only (demoted).
  sensors_disabled?: boolean;
};
