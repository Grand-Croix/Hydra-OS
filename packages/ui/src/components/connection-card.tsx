import { Cable, ChevronRight } from 'lucide-react';
import * as React from 'react';

import { Badge } from './badge';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './card';
import { SummaryRow } from './detail-section';
import { Switch } from './switch';

export type ConnectionPathStatus = 'complete' | 'farEndMissing' | 'notCabled';
export type CableStatus = 'CONNECTED' | 'PLANNED' | 'DECOMMISSIONING';

const PATH_BADGE: Record<ConnectionPathStatus, { label: string; variant: 'success' | 'warning' | 'outline' }> = {
  complete: { label: 'Complete', variant: 'success' },
  farEndMissing: { label: 'Far end missing', variant: 'warning' },
  notCabled: { label: 'Not cabled', variant: 'outline' },
};

const CABLE_STATUS_BADGE: Record<Exclude<CableStatus, 'CONNECTED'>, { label: string; variant: 'info' | 'warning' }> = {
  PLANNED: { label: 'Planned', variant: 'info' },
  DECOMMISSIONING: { label: 'Decommissioning', variant: 'warning' },
};

/** Path status of a port's cable: both ends known, only this end, or no cable. */
export function ConnectionPathBadge({ status }: { status: ConnectionPathStatus }) {
  const { label, variant } = PATH_BADGE[status];
  return (
    <Badge variant={variant} size="sm">
      {label}
    </Badge>
  );
}

/** Cable status badge; a connected cable is the norm and renders nothing. */
export function CableStatusBadge({ status }: { status?: CableStatus | null }) {
  if (!status || status === 'CONNECTED') return null;
  const { label, variant } = CABLE_STATUS_BADGE[status];
  return (
    <Badge variant={variant} size="sm">
      {label}
    </Badge>
  );
}

interface ConnectionEnds {
  pathStatus: ConnectionPathStatus;
  /** Chip for the cable on this port. */
  cable?: React.ReactNode;
  /** Chip for the far-end device. */
  device?: React.ReactNode;
  /** Chip for the far-end port. */
  port?: React.ReactNode;
}

/** `device › port`; null (not an empty element) when either is missing, so SummaryRow falls back to the em dash. */
export function farEnd({ device, port }: Pick<ConnectionEnds, 'device' | 'port'>): React.ReactNode {
  if (!device || !port) return null;
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      <span className="flex min-w-0">{device}</span>
      <ChevronRight className="text-text-muted size-3 shrink-0" />
      <span className="flex shrink-0">{port}</span>
    </span>
  );
}

export interface ConnectionCardProps extends ConnectionEnds {
  cableStatus?: CableStatus | null;
  /** Renders the "Mark connected" switch; only interfaces carry the flag. */
  markConnected?: { checked: boolean; onCheckedChange: (checked: boolean) => void; disabled?: boolean };
  /** Action menu, top right next to the status badge. */
  actions?: React.ReactNode;
  /** Trace link, below the rows. */
  trace?: React.ReactNode;
}

/** Detail-page card for a port's cable: cable chip, far-end chips, path status and actions. */
export function ConnectionCard({
  pathStatus,
  cable,
  cableStatus,
  device,
  port,
  markConnected,
  actions,
  trace,
}: ConnectionCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Cable className="h-5 w-5" />
          Connection
        </CardTitle>
        <CardAction className="flex items-center gap-2">
          <ConnectionPathBadge status={pathStatus} />
          <CableStatusBadge status={cableStatus} />
          {actions}
        </CardAction>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Cable">{cable}</SummaryRow>
        <SummaryRow label="Far end">{farEnd({ device, port })}</SummaryRow>
        {markConnected ? (
          <SummaryRow label="Mark connected">
            <Switch
              checked={markConnected.checked}
              onCheckedChange={(checked) => markConnected.onCheckedChange(checked)}
              disabled={markConnected.disabled}
              aria-label="Mark connected"
            />
          </SummaryRow>
        ) : null}
        {trace ? <div className="pt-2">{trace}</div> : null}
      </CardContent>
    </Card>
  );
}

/** Table-cell form of the same data: `cable · device › port`. */
export function ConnectionCell({ pathStatus, cable, device, port }: ConnectionEnds) {
  if (pathStatus === 'notCabled') return <span className="text-text-muted">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {cable}
      <span className="text-text-muted">·</span>
      {pathStatus === 'complete' ? (
        farEnd({ device, port })
      ) : (
        <span className="text-text-muted text-xs">far end missing</span>
      )}
    </span>
  );
}
