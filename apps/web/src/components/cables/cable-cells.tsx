import type { DcimCableEnd } from '@repo/api-client';
import { NotTerminatedBadge } from '@repo/domain-ui/components/cable-badges';
import { farEnd } from '@repo/ui/components/connection-card';
import { portEntityKind } from '~/components/connection-card';
import { EntityChip } from '~/components/entity-chip';
import { EndOwnerChip } from '~/components/summary-chips';

export function PortChip({ port }: { port: DcimCableEnd['port'] }) {
  return <EntityChip kind={portEntityKind[port.type]} id={port.id} label={port.name} />;
}

/** Device (or circuit) › port for one cable end; null when the side has no termination. */
export function cableEndChips(end: DcimCableEnd | null) {
  if (!end) return null;
  return farEnd({ device: <EndOwnerChip end={end} />, port: <PortChip port={end.port} /> });
}

/** Table cell for one side: the end's chips, or an amber marker where the cable is not terminated. */
export function CableEndCell({ end }: { end: DcimCableEnd | null }) {
  return cableEndChips(end) ?? <NotTerminatedBadge />;
}
