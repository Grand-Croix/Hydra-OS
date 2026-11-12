import type { Asn } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { asnLabel, formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

function useAsn(id: string) {
  const { data, isPending } = tsr.getAsn.useQuery({
    queryKey: ['asn', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const asnPanel = definePanel<Asn>(entityIcon('asn'), {
  useItem: useAsn,
  title: (asn) => asnLabel(asn.asn),
  counts: (asn) => [{ label: 'Sessions', value: asn.sessionCount }],
  sections: (asn) => (
    <>
      <DetailSection icon={Info} title="ASN">
        <SummaryRow label="Asdot">{asn.asdot}</SummaryRow>
        <SummaryRow label="Description">{asn.description}</SummaryRow>
        <SummaryRow label="Organization">
          <SummaryChip kind="organization" summary={asn.organization} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(asn.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(asn.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (asn) => (
    <PermittedAction resource="network" action="update">
      {(pending) => (
        <ButtonLink disabled={pending} variant="outline" to="/ipam/asns/$asnId/edit" params={{ asnId: asn.id }}>
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (asn) => linkOptions({ to: '/ipam/asns/$asnId', params: { asnId: asn.id } }),
});
