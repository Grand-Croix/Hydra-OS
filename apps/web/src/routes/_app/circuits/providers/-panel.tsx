import type { Provider } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';

import { definePanel } from '@repo/ui/components/entity-panel';
import { entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

export function useProvider(id: string) {
  const { data, isPending } = tsr.getProvider.useQuery({
    queryKey: ['provider', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const providerPanel = definePanel<Provider>(entityIcon('provider'), {
  useItem: useProvider,
  title: (provider) => provider.name,
  counts: (provider) => [
    { label: 'Circuits', value: provider.circuitCount },
    { label: 'Networks', value: provider.networkCount },
  ],
  sections: (provider) => (
    <>
      <DetailSection icon={Info} title="Provider">
        <SummaryRow label="Slug">{provider.slug}</SummaryRow>
        <SummaryRow label="Description">{provider.description}</SummaryRow>
        <SummaryRow label="Comments">{provider.comments}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(provider.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(provider.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (provider) => (
    <OperatorOnly>
      <ButtonLink variant="outline" to="/circuits/providers/$providerId/edit" params={{ providerId: provider.id }}>
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (provider) => linkOptions({ to: '/circuits/providers/$providerId', params: { providerId: provider.id } }),
});
