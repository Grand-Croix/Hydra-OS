import {
  DcimFeedLegPhaseSchema,
  type DcimFeedSide,
  type DcimPowerOutletType,
  type DcimPowerPortType,
} from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import type { ComponentProps } from 'react';

type BadgeVariant = ComponentProps<typeof Badge>['variant'];
type Option = { value: string; label: string };

// The DC team colour-codes redundant feeds: A is the red circuit, B the blue one.
const FEED_SIDE: Record<DcimFeedSide, { label: string; variant: BadgeVariant }> = {
  A: { label: 'Feed A', variant: 'offline' },
  B: { label: 'Feed B', variant: 'info' },
};

export const FEED_SIDE_OPTIONS = Object.entries(FEED_SIDE).map(([value, { label }]) => ({ value, label }));

export function FeedSideBadge({ side }: { side: DcimFeedSide }) {
  const { label, variant } = FEED_SIDE[side];
  return <Badge variant={variant}>{label}</Badge>;
}

const POWER_PORT_TYPES: Record<DcimPowerPortType, string> = {
  IEC_C14: 'IEC C14',
  IEC_C20: 'IEC C20',
  NEMA_515P: 'NEMA 5-15P',
  NEMA_L630P: 'NEMA L6-30P',
  OTHER: 'Other',
};

const POWER_OUTLET_TYPES: Record<DcimPowerOutletType, string> = {
  IEC_C13: 'IEC C13',
  IEC_C19: 'IEC C19',
  NEMA_515R: 'NEMA 5-15R',
  NEMA_L630R: 'NEMA L6-30R',
  OTHER: 'Other',
};

export const POWER_PORT_TYPE_OPTIONS: Option[] = Object.entries(POWER_PORT_TYPES).map(([value, label]) => ({
  value,
  label,
}));

export const POWER_OUTLET_TYPE_OPTIONS: Option[] = Object.entries(POWER_OUTLET_TYPES).map(([value, label]) => ({
  value,
  label,
}));

export const FEED_LEG_PHASE_OPTIONS: Option[] = DcimFeedLegPhaseSchema.options.map((phase) => ({
  value: phase,
  label: `Phase ${phase}`,
}));

export function optionLabel(options: Option[], value: string | null): string | null {
  return value ? (options.find((option) => option.value === value)?.label ?? value) : null;
}

export function wattsLabel(watts: number | null): string | null {
  return watts === null ? null : `${watts.toLocaleString()} W`;
}
