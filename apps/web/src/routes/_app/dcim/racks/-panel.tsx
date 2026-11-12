import type { DcimRackDetail } from '@repo/api-client';
import { FacilityIdBadge, RackSpaceBar, RackStatusBadge } from '@repo/domain-ui/components/rack-views';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info, MapPin } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { useRack, useRackActions } from '~/components/racks/use-rack';
import { SummaryChip } from '~/components/summary-chips';

function RackEditLink({ rackId }: { rackId: string }) {
  const actions = useRackActions();
  if (!actions.showsEdit) return null;
  return (
    <ButtonLink variant="outline" to="/dcim/racks/$rackId/edit" params={{ rackId }} disabled={actions.disabled}>
      Edit
    </ButtonLink>
  );
}

export const rackPanel = definePanel<DcimRackDetail>(entityIcon('rack'), {
  useItem: useRack,
  title: (rack) => rack.name,
  status: (rack) => (
    <span className="flex items-center gap-2">
      <FacilityIdBadge facilityId={rack.facilityId} />
      <RackStatusBadge status={rack.status} />
    </span>
  ),
  counts: (rack) => [
    { label: 'Devices', value: rack.deviceCount },
    { label: 'Units used', value: rack.usedU },
  ],
  sections: (rack) => (
    <>
      <DetailSection icon={Info} title="Rack">
        <SummaryRow label="Facility ID">{rack.facilityId}</SummaryRow>
        <SummaryRow label="Role">
          <SummaryChip kind="rackRole" summary={rack.role} />
        </SummaryRow>
        <SummaryRow label="Space">
          <RackSpaceBar rack={rack} detailed className="w-56" />
        </SummaryRow>
        <SummaryRow label="Tags">{rack.tags.length > 0 ? <TagChips tags={rack.tags} /> : null}</SummaryRow>
      </DetailSection>
      <DetailSection icon={MapPin} title="Location">
        <SummaryRow label="Region">
          <SummaryChip kind="region" summary={rack.zone.region} />
        </SummaryRow>
        <SummaryRow label="Zone">
          <SummaryChip kind="zone" summary={rack.zone} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(rack.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(rack.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (rack) => <RackEditLink rackId={rack.id} />,
  fullPage: (rack) => linkOptions({ to: '/dcim/racks/$rackId', params: { rackId: rack.id } }),
});
