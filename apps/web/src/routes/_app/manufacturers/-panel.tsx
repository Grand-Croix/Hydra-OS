import type { Manufacturer } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';

import { definePanel } from '@repo/ui/components/entity-panel';
import { entityIcon } from '~/components/entity-chip';
import { tsr } from '~/lib/api';

function useManufacturer(id: string) {
  const { data, isPending } = tsr.getManufacturer.useQuery({
    queryKey: ['manufacturer', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const manufacturerPanel = definePanel<Manufacturer>(entityIcon('manufacturer'), {
  useItem: useManufacturer,
  title: (manufacturer) => manufacturer.name,
  counts: (manufacturer) => [{ label: 'Device models', value: manufacturer.deviceModelCount }],
  sections: (manufacturer) => (
    <>
      <DetailSection icon={Info} title="Manufacturer">
        <SummaryRow label="Slug">{manufacturer.slug}</SummaryRow>
        <SummaryRow label="Description">{manufacturer.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(manufacturer.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(manufacturer.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (manufacturer) => (
    <ButtonLink variant="outline" to="/manufacturers/$manufacturerId/edit" params={{ manufacturerId: manufacturer.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (manufacturer) =>
    linkOptions({ to: '/manufacturers/$manufacturerId', params: { manufacturerId: manufacturer.id } }),
});
