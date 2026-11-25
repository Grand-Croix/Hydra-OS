import type { ProviderNetwork } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { PROVIDER_NETWORK_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Spline, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/circuits/provider-networks/$networkId')({
  staticData: { breadcrumb: (data) => (data as ProviderNetwork)?.name ?? 'Provider Network' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['provider-network', params.networkId],
      queryFn: () => tsr.getProviderNetwork.query({ params: { id: params.networkId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load provider network');
    return response.body;
  },
  component: ProviderNetworkLayout,
});

function ProviderNetworkLayout() {
  const { networkId } = Route.useParams();

  const { data, isPending } = tsr.getProviderNetwork.useQuery({
    queryKey: ['provider-network', networkId],
    queryData: { params: { id: networkId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Provider Network Detail');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">Provider network not found.</p>;
  }

  const network = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={network.name} />}
        facts={
          <>
            <EntityFact label="Provider" kind="provider" target={network.provider} />
            <HeaderFact label="Circuits" icon={Spline}>
              {network.circuitCount}
            </HeaderFact>
          </>
        }
        actions={
          <OperatorOnly>
            <ButtonLink
              variant="outline"
              size="sm"
              to="/circuits/provider-networks/$networkId/edit"
              params={{ networkId }}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink
              variant="destructive"
              size="sm"
              to="/circuits/provider-networks/$networkId/delete"
              params={{ networkId }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </OperatorOnly>
        }
      >
        <DetailTabs basePath={`/circuits/provider-networks/${networkId}`} tabs={PROVIDER_NETWORK_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
