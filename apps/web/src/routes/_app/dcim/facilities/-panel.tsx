import type { FacilityDetail } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Contact, Info } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';
import { ExternalLink } from './-external-link';

function useFacility(id: string) {
  const { data, isPending } = tsr.getFacility.useQuery({
    queryKey: ['facility', id],
    queryData: { params: { facilityId: id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const facilityPanel = definePanel<FacilityDetail>(entityIcon('facility'), {
  useItem: useFacility,
  title: (facility) => facility.name,
  counts: (facility) => [
    { label: 'Colocations', value: facility.colocationCount },
    { label: 'Contacts', value: facility.contactCount },
  ],
  sections: (facility) => (
    <>
      <DetailSection icon={Info} title="Facility">
        <SummaryRow label="Operator">{facility.operator}</SummaryRow>
        <SummaryRow label="Website">{facility.website ? <ExternalLink href={facility.website} /> : null}</SummaryRow>
        <SummaryRow label="Notes">{facility.notes}</SummaryRow>
      </DetailSection>
      {facility.contacts.length > 0 && (
        <DetailSection icon={Contact} title="Contacts">
          {facility.contacts.map((contact) => (
            <SummaryRow key={contact.id} label={contact.name}>
              {contact.title || contact.email}
            </SummaryRow>
          ))}
        </DetailSection>
      )}
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(facility.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(facility.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (facility) => (
    <OperatorOnly>
      <ButtonLink variant="outline" to="/dcim/facilities/$facilityId/edit" params={{ facilityId: facility.id }}>
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (facility) => linkOptions({ to: '/dcim/facilities/$facilityId', params: { facilityId: facility.id } }),
});
