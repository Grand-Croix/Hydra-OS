import type { ProviderNetwork } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';

import { EntityChip, entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

function useProviderNetwork(id: string) {
  const { data, isPending } = tsr.getProviderNetwork.useQuery({
    queryKey: ['provider-network', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const providerNetworkPanel = definePanel<ProviderNetwork>(entityIcon('providerNetwork'), {
  useItem: useProviderNetwork,
  title: (network) => network.name,
  counts: (network) => [{ label: 'Circuits', value: network.circuitCount }],
  sections: (network) => (
    <>
      <DetailSection icon={Info} title="Provider network">
        <SummaryRow label="Provider">
          <EntityChip kind="provider" id={network.provider.id} label={network.provider.name} />
        </SummaryRow>
        <SummaryRow label="Description">{network.description}</SummaryRow>
        <SummaryRow label="Comments">{network.comments}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(network.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(network.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (network) => (
    <OperatorOnly>
      <ButtonLink variant="outline" to="/circuits/provider-networks/$networkId/edit" params={{ networkId: network.id }}>
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (network) =>
    linkOptions({ to: '/circuits/provider-networks/$networkId', params: { networkId: network.id } }),
});
