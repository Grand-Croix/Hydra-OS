import type { DcimCableStatus } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { CableStatusBadge as PlannedOrDecommissioningBadge } from '@repo/ui/components/connection-card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { isOneEnded } from '@repo/utils';
import { TriangleAlert } from 'lucide-react';

/** Every status, Connected included; the connection card's badge stays silent on the connected norm. */
export function CableStatusBadge({ status }: { status: DcimCableStatus }) {
  return status === 'CONNECTED' ? (
    <Badge variant="success" size="sm">
      Connected
    </Badge>
  ) : (
    <PlannedOrDecommissioningBadge status={status} />
  );
}

export function NotTerminatedBadge() {
  return (
    <Badge variant="warning" size="sm">
      Not terminated
    </Badge>
  );
}

export function TypeMismatchIcon() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriangleAlert className="text-status-warning size-4 shrink-0" aria-label="Type mismatch" />
      </TooltipTrigger>
      <TooltipContent>Both ends are interfaces of different types</TooltipContent>
    </Tooltip>
  );
}

interface FlaggedCable {
  aTermination: unknown;
  bTermination: unknown;
  typeMismatch: boolean;
}

/** Data-quality flags: a missing side and interface ends whose types differ; null when the cable is clean. */
export function cableFlags(cable: FlaggedCable) {
  const oneEnded = isOneEnded(cable);
  if (!oneEnded && !cable.typeMismatch) return null;
  return (
    <span className="inline-flex flex-wrap gap-2">
      {oneEnded ? (
        <Badge variant="warning" size="sm">
          One-ended cable
        </Badge>
      ) : null}
      {cable.typeMismatch ? (
        <Badge variant="warning" size="sm">
          <TriangleAlert className="mr-1 h-3 w-3" />
          Type mismatch
        </Badge>
      ) : null}
    </span>
  );
}
