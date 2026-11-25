import type { Gateway } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { GATEWAY_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/gateways/$gatewayId')({
  staticData: {
    breadcrumb: (data) => {
      const gateway = data as Gateway | null;
      return gateway ? gateway.gatewayIp.address : 'Gateway';
    },
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['gateway', params.gatewayId],
      queryFn: () => tsr.getGateway.query({ params: { id: params.gatewayId } }),
    });
    return response.status === 200 ? response.body : null;
  },
  component: GatewayLayout,
  pendingComponent: IpamDetailLayoutSkeleton,
});

function GatewayLayout() {
  const { gatewayId } = Route.useParams();

  const { data, isPending } = tsr.getGateway.useQuery({
    queryKey: ['gateway', gatewayId],
    queryData: { params: { id: gatewayId } },
  });

  useDocumentTitle(data?.status === 200 ? `Gateway ${data.body.gatewayIp.address}` : 'Gateway Detail');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!data || data.status !== 200) {
    return <p className="text-muted-foreground py-8 text-center">Gateway not found.</p>;
  }

  const gateway = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={`Gateway ${gateway.gatewayIp.address}`} />}
        facts={
          <>
            <EntityFact label="Prefix" kind="prefix" target={{ id: gateway.prefix.id, name: gateway.prefix.prefix }} />
            <EntityFact label="VRF" kind="vrf" target={gateway.vrf} />
          </>
        }
        actions={
          <>
            <PermittedAction resource="ipam" action="update">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="outline"
                  size="sm"
                  to="/ipam/gateways/$gatewayId/edit"
                  params={{ gatewayId }}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </ButtonLink>
              )}
            </PermittedAction>
            <PermittedAction resource="ipam" action="delete">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="destructive"
                  size="sm"
                  to="/ipam/gateways/$gatewayId/delete"
                  params={{ gatewayId }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </ButtonLink>
              )}
            </PermittedAction>
          </>
        }
      >
        <DetailTabs basePath={`/ipam/gateways/${gatewayId}`} tabs={GATEWAY_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
