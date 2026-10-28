import type { DcimRegion } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info, MapPin } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';
import { formatCentroid } from './-region-geography';

function useRegion(id: string) {
  const { data, isPending } = tsr.getRegion.useQuery({
    queryKey: ['region', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const regionPanel = definePanel<DcimRegion>(entityIcon('region'), {
  useItem: useRegion,
  title: (region) => region.name,
  status: (region) => (region.color ? <ColorSwatch color={region.color} compact /> : null),
  counts: (region) => [{ label: 'Zones', value: region.zoneCount }],
  sections: (region) => (
    <>
      <DetailSection icon={Info} title="Region">
        <SummaryRow label="Slug">{region.slug}</SummaryRow>
        <SummaryRow label="Description">{region.description}</SummaryRow>
        <SummaryRow label="Color">{region.color ? <ColorSwatch color={region.color} /> : null}</SummaryRow>
        <SummaryRow label="Priority">{region.priority}</SummaryRow>
      </DetailSection>
      <DetailSection icon={MapPin} title="Geography">
        <SummaryRow label="Centroid">{formatCentroid(region)}</SummaryRow>
        <SummaryRow label="Polygons">{region.boundary.coordinates.length}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(region.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(region.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (region) => (
    <OperatorOnly>
      <ButtonLink variant="outline" to="/dcim/regions/$regionId/edit" params={{ regionId: region.id }}>
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (region) => linkOptions({ to: '/dcim/regions/$regionId', params: { regionId: region.id } }),
});
