import type { CircuitStatus } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import type { ComponentProps } from 'react';

type BadgeVariant = ComponentProps<typeof Badge>['variant'];

const CIRCUIT_STATUS: Record<CircuitStatus, { label: string; variant: BadgeVariant }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  PLANNED: { label: 'Planned', variant: 'info' },
  OFFLINE: { label: 'Offline', variant: 'offline' },
  DEPROVISIONING: { label: 'Deprovisioning', variant: 'warning' },
  DECOMMISSIONED: { label: 'Decommissioned', variant: 'outline' },
};

export const CIRCUIT_STATUS_OPTIONS = Object.entries(CIRCUIT_STATUS).map(([value, { label }]) => ({
  value,
  label,
}));

export function CircuitStatusBadge({ status }: { status: CircuitStatus }) {
  const { label, variant } = CIRCUIT_STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}

/** Circuit type name with a `CircuitType.color` dot. */
export function CircuitTypeBadge({ name, color }: { name: string; color: string | null }) {
  return (
    <Badge variant="secondary" className="gap-1.5">
      {color ? <ColorSwatch color={color} compact className="[&>span]:size-2" /> : null}
      {name}
    </Badge>
  );
}

const KBPS_PER_GBPS = 1_000_000;
const KBPS_PER_MBPS = 1_000;

export function formatCommitRate(kbps: number): string {
  if (kbps % KBPS_PER_GBPS === 0) return `${kbps / KBPS_PER_GBPS} Gbps`;
  if (kbps % KBPS_PER_MBPS === 0) return `${kbps / KBPS_PER_MBPS} Mbps`;
  return `${kbps} Kbps`;
}

/** Kbps rate as Gbps/Mbps/Kbps; null stays null so `SummaryRow` renders its dash. */
export const circuitRateLabel = (kbps: number | null) => (kbps == null ? null : formatCommitRate(kbps));
