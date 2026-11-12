import type { Zone, ZoneInventory } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Crown, Info, MapPin, Network, Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';

type ZoneWithInventory = Zone & { inventory: ZoneInventory | null };

function useZone(id: string) {
  const zone = tsr.getZoneById.useQuery({ queryKey: ['zone', id], queryData: { params: { zoneId: id } } });
  const inventory = tsr.getZoneInventory.useQuery({
    queryKey: ['zone', id, 'inventory'],
    queryData: { params: { zoneId: id } },
  });
  const item: ZoneWithInventory | null =
    zone.data?.status === 200
      ? { ...zone.data.body, inventory: inventory.data?.status === 200 ? inventory.data.body : null }
      : null;
  return { item, isPending: zone.isPending };
}

function CommissionButton({ zoneId }: { zoneId: string }) {
  const { can } = usePermissions();
  if (!can('device', 'create')) return null;
  return (
    <ButtonLink variant="outline" to="/dcim/zones/$zoneId/commission" params={{ zoneId }}>
      <Plus className="mr-2 h-4 w-4" />
      Commission Servers
    </ButtonLink>
  );
}

function EditButton({ zoneId }: { zoneId: string }) {
  const { can } = usePermissions();
  if (!can('zone', 'update')) return null;
  return (
    <ButtonLink variant="outline" to="/dcim/zones/$zoneId/edit" params={{ zoneId }}>
      Edit
    </ButtonLink>
  );
}

function deviceTotal(inventory: ZoneInventory): number {
  return inventory.devicesByRole.reduce((total, { count }) => total + count, 0);
}

export const zonePanel = definePanel<ZoneWithInventory>(entityIcon('zone'), {
  useItem: useZone,
  title: (zone) => zone.name,
  counts: (zone) =>
    zone.inventory
      ? [
          { label: 'Devices', value: deviceTotal(zone.inventory) },
          { label: 'Racks', value: zone.inventory.racks },
          { label: 'Prefixes', value: zone.inventory.prefixes },
          { label: 'Circuits', value: zone.inventory.circuits },
        ]
      : [],
  sections: (zone) => {
    const addr = zone.primaryAddress;
    return (
      <>
        <DetailSection icon={Info} title="Zone">
          <SummaryRow label="Region">
            <SummaryChip kind="region" summary={zone.region} />
          </SummaryRow>
          <SummaryRow label="Facility">
            <SummaryChip kind="facility" summary={zone.colocation?.facility ?? null} />
          </SummaryRow>
          <SummaryRow label="Colocation">
            <SummaryChip kind="colocation" summary={zone.colocation} />
          </SummaryRow>
          <SummaryRow label="Organization">
            <SummaryChip kind="organization" summary={zone.organization} />
          </SummaryRow>
        </DetailSection>
        <DetailSection icon={MapPin} title="Location">
          <SummaryRow label="Address">{addr?.formattedAddress}</SummaryRow>
          <SummaryRow label="Timezone">{addr?.timezone}</SummaryRow>
          <SummaryRow label="Coordinates">
            {addr?.latitude != null && addr.longitude != null
              ? `${addr.latitude.toFixed(4)}, ${addr.longitude.toFixed(4)}`
              : null}
          </SummaryRow>
          <SummaryRow label="Shipping">
            {zone.shippingAddress?.formattedAddress ?? 'Same as primary address'}
          </SummaryRow>
        </DetailSection>
        <DetailSection icon={Network} title={`Bridges (${zone.bridges.length})`}>
          {zone.bridges.map((bridge) => (
            <SummaryRow key={bridge.id} label="Bridge">
              <span className="flex items-center gap-1.5">
                <SummaryChip kind="bridge" summary={bridge} />
                {bridge.is_leader && (
                  <Badge variant="info" className="gap-1">
                    <Crown className="h-3 w-3" />
                    Leader
                  </Badge>
                )}
                <Badge variant={bridge.online ? 'success' : 'destructive'}>
                  {bridge.online ? 'Online' : 'Offline'}
                </Badge>
              </span>
            </SummaryRow>
          ))}
        </DetailSection>
        <DetailSection icon={Clock} title="Timestamps">
          <SummaryRow label="Created">{formatShortDateTime(zone.createdAt)}</SummaryRow>
          <SummaryRow label="Updated">{formatShortDateTime(zone.updatedAt)}</SummaryRow>
        </DetailSection>
      </>
    );
  },
  actions: (zone) => (
    <>
      <CommissionButton zoneId={zone.id} />
      <EditButton zoneId={zone.id} />
    </>
  ),
  fullPage: (zone) => linkOptions({ to: '/dcim/zones/$zoneId', params: { zoneId: zone.id } }),
});
