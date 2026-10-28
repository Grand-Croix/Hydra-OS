import type { ProviderNetwork } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { MetadataCard } from '@repo/ui/components/metadata-card';
import { getRouteApi } from '@tanstack/react-router';
import { FileText, Pencil } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { tsr } from '~/lib/api';
import { CircuitsTable } from '../../-circuits-table';

const networkRoute = getRouteApi('/_app/circuits/provider-networks/$networkId');

const ProviderNetworkIcon = entityIcon('providerNetwork');

/** Overview body; the delete dialog route renders it behind its dialog so the page stays in place. */
export function ProviderNetworkOverview() {
  const { networkId } = networkRoute.useParams();
  const { data } = tsr.getProviderNetwork.useQuery({
    queryKey: ['provider-network', networkId],
    queryData: { params: { id: networkId } },
  });
  const network: ProviderNetwork | undefined = data?.status === 200 ? data.body : undefined;
  if (!network) return null;
  const editAction = (
    <ButtonLink
      variant="ghost"
      size="sm"
      className="h-7 px-2"
      to="/circuits/provider-networks/$networkId/edit"
      params={{ networkId: network.id }}
    >
      <Pencil className="mr-1 h-3 w-3" />
      Edit
    </ButtonLink>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FactCard icon={ProviderNetworkIcon} title="Provider network" action={editAction}>
          <SummaryRow label="Name">{network.name}</SummaryRow>
          <SummaryRow label="Provider">
            <EntityChip kind="provider" id={network.provider.id} label={network.provider.name} />
          </SummaryRow>
          <SummaryRow label="Circuits">{network.circuitCount}</SummaryRow>
        </FactCard>
        <FactCard icon={FileText} title="Notes" action={editAction}>
          <SummaryRow label="Description">{network.description}</SummaryRow>
          <SummaryRow label="Comments">{network.comments}</SummaryRow>
        </FactCard>
      </div>
      <CircuitsTable filter={{ providerNetworkId: network.id }} />
      <MetadataCard id={network.id} createdAt={network.createdAt} updatedAt={network.updatedAt} />
    </div>
  );
}
