import type { ColocationDetail } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions, useParams } from '@tanstack/react-router';
import { Clock, Contact, Info } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

// The panel only opens under /dcim/facilities/$facilityId, which is where the nested read gets its facility.
function useColocation(id: string) {
  const { facilityId } = useParams({ strict: false });
  const { data, isPending } = tsr.getColocation.useQuery({
    queryKey: ['colocation', facilityId, id],
    queryData: { params: { facilityId: facilityId ?? '', colocationId: id } },
    enabled: Boolean(facilityId),
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const colocationPanel = definePanel<ColocationDetail>(entityIcon('colocation'), {
  useItem: useColocation,
  title: (colocation) => colocation.name,
  counts: (colocation) => [
    { label: 'Zones', value: colocation.zoneCount },
    { label: 'Contacts', value: colocation.contactCount },
  ],
  sections: (colocation) => (
    <>
      <DetailSection icon={Info} title="Colocation">
        <SummaryRow label="Facility">
          <EntityChip kind="facility" id={colocation.facility.id} label={colocation.facility.name} />
        </SummaryRow>
        <SummaryRow label="Notes">{colocation.notes}</SummaryRow>
      </DetailSection>
      {colocation.contacts.length > 0 && (
        <DetailSection icon={Contact} title="Contacts">
          {colocation.contacts.map((contact) => (
            <SummaryRow key={contact.id} label={contact.name}>
              {contact.title || contact.email}
            </SummaryRow>
          ))}
        </DetailSection>
      )}
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(colocation.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(colocation.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (colocation) => (
    <OperatorOnly>
      <ButtonLink
        variant="outline"
        to="/dcim/facilities/$facilityId/colocations/$colocationId/edit"
        params={{ facilityId: colocation.facility.id, colocationId: colocation.id }}
      >
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (colocation) =>
    linkOptions({
      to: '/dcim/facilities/$facilityId/colocations/$colocationId',
      params: { facilityId: colocation.facility.id, colocationId: colocation.id },
    }),
});
