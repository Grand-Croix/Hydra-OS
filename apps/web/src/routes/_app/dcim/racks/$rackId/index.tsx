import { RackSpaceBar, RackStatusBadge } from '@repo/domain-ui/components/rack-views';
import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { FactGrid, FactStack } from '@repo/ui/components/fact-grid';
import { createFileRoute } from '@tanstack/react-router';
import { PackageOpen, Pencil, Ruler } from 'lucide-react';
import { DeviceRoleCountRows } from '~/components/devices/device-role-counts';
import { entityIcon } from '~/components/entity-chip';
import { useRack, useRackActions } from '~/components/racks/use-rack';
import { SummaryChip } from '~/components/summary-chips';

const RackIcon = entityIcon('rack');

export const Route = createFileRoute('/_app/dcim/racks/$rackId/')({
  component: RackOverview,
});

function RackOverview() {
  const { rackId } = Route.useParams();
  const { item: rack } = useRack(rackId);
  const actions = useRackActions();
  if (!rack) return null;

  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard
          icon={RackIcon}
          title="Rack"
          action={
            actions.showsEdit && (
              <ButtonLink
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                to="/dcim/racks/$rackId/edit"
                params={{ rackId }}
                disabled={actions.disabled}
              >
                <Pencil className="mr-1 h-3 w-3" />
                Edit
              </ButtonLink>
            )
          }
        >
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={rack.zone} />
          </SummaryRow>
          <SummaryRow label="Region">
            <SummaryChip kind="region" summary={rack.zone.region} />
          </SummaryRow>
          <SummaryRow label="Organization">
            <SummaryChip kind="organization" summary={rack.organization} />
          </SummaryRow>
          <SummaryRow label="Status">
            <RackStatusBadge status={rack.status} />
          </SummaryRow>
          <SummaryRow label="Role">
            <SummaryChip kind="rackRole" summary={rack.role} />
          </SummaryRow>
          <SummaryRow label="Facility ID">{rack.facilityId}</SummaryRow>
          <SummaryRow label="Serial">{rack.serial}</SummaryRow>
          <SummaryRow label="Asset tag">{rack.assetTag}</SummaryRow>
          <SummaryRow label="Description">{rack.description}</SummaryRow>
          <SummaryRow label="Space">
            <RackSpaceBar rack={rack} detailed className="w-72" />
          </SummaryRow>
        </FactCard>
        <FactStack>
          <FactCard icon={Ruler} title="Dimensions">
            <SummaryRow label="Height">{rack.heightU}U</SummaryRow>
            <SummaryRow label="Starting unit">U{rack.startingUnit}</SummaryRow>
            <SummaryRow label="Devices">{rack.deviceCount}</SummaryRow>
          </FactCard>
          <FactCard icon={PackageOpen} title="Unracked in this zone">
            <DeviceRoleCountRows
              counts={rack.unrackedInZone}
              filters={`zone:eq:${rack.zone.name}|unracked:eq:Yes`}
              emptyMessage="Every device in this zone is racked."
            />
          </FactCard>
        </FactStack>
      </FactGrid>
    </div>
  );
}
