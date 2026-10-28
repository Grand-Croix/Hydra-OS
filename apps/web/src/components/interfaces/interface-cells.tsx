import type { DcimInterface } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';

/** Each assigned address as a chip, its VRF trailing; stacked so v4 and v6 read as one column. */
export function IpAddressChips({ ips }: { ips: DcimInterface['ipAddresses'] }) {
  if (ips.length === 0) return <EmptyCell />;
  return (
    <div className="flex flex-col items-start gap-1">
      {ips.map((ip) => (
        <EntityChip key={ip.id} kind="ipAddress" id={ip.id} label={ip.address} secondary={ip.vrf?.name} />
      ))}
    </div>
  );
}

export function EnabledBadge({ enabled }: { enabled: boolean }) {
  return (
    <Badge variant={enabled ? 'success' : 'outline'} size="sm">
      {enabled ? 'Enabled' : 'Disabled'}
    </Badge>
  );
}
