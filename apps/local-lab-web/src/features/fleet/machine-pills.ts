import type { BmcProbe, FleetNodeSeed } from '@/contract';

const ONLINE_TONE = 'text-status-online/90';
const WARNING_TONE = 'text-status-warning/90';

export type PillValue = { value: string; tone: string };

const SEED_TONE = 'text-accent/90';
// the lab's ADDABLE_NODE_KINDS labels; apps/local-lab-web cannot import apps/local-lab
const SEED_LABEL: Record<Exclude<FleetNodeSeed, 'server'>, string> = {
  commissioning: 'commissioning',
  none: 'discoverable',
};

/** A server node is the default and carries no pill; so does a row with no seed (orphan or bare metal). */
export function seedPill(seed: FleetNodeSeed | null | undefined): PillValue | null {
  if (seed === null || seed === undefined || seed === 'server') return null;
  return { value: SEED_LABEL[seed], tone: SEED_TONE };
}

export function bmcPill(bmc: BmcProbe | null): PillValue {
  const value = bmc === null ? 'n/a' : bmc.reachable === 'ok' ? (bmc.powerState ?? 'ok') : bmc.reachable;
  return { value, tone: bmc?.reachable === 'ok' ? ONLINE_TONE : WARNING_TONE };
}

/** `identitySplit` is the config page's PXE-106 reading; the fleet card has no findings scan of its own and takes the default. */
export function hubPill(deviceId: string | null, identitySplit = false): PillValue {
  const value = identitySplit ? 'split' : deviceId === null ? 'no device' : deviceId;
  return { value, tone: identitySplit || deviceId === null ? WARNING_TONE : ONLINE_TONE };
}
