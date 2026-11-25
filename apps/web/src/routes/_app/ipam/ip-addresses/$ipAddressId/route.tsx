import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { IP_ADDRESS_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { useIpAddress } from '~/components/ip-addresses/use-ip-address';
import { PermittedAction } from '~/components/permitted-action';
import { TagsEditor } from '~/components/tags-editor';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId')({
  staticData: {
    breadcrumb: (data) => (isRecord(data) && typeof data.address === 'string' ? data.address : 'IP Address'),
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['ip-address', params.ipAddressId],
      queryFn: () => tsr.getIpAddress.query({ params: { id: params.ipAddressId } }),
    });
    return response.status === 200 ? response.body : null;
  },
  component: IpAddressLayout,
  pendingComponent: IpamDetailLayoutSkeleton,
});

function IpAddressLayout() {
  const { ipAddressId } = Route.useParams();
  const { item: ipAddress, isPending } = useIpAddress(ipAddressId);

  useDocumentTitle(ipAddress?.address ?? 'IP Address Detail');

  return (
    <div className="space-y-6">
      {isPending && <IpamDetailLayoutSkeleton />}
      {!isPending && !ipAddress && <p className="text-text-muted py-8 text-center">IP address not found.</p>}
      {ipAddress && (
        <PageHeader
          variant="detail"
          title={<TypewriterText text={ipAddress.address} />}
          meta={<IpamStatusBadge status={ipAddress.status} />}
          facts={
            <>
              <EntityFact label="VRF" kind="vrf" target={ipAddress.vrf} />
              <EntityFact label="Zone" kind="zone" target={ipAddress.interface?.device.zone ?? null} />
            </>
          }
          tags={<TagsEditor key={ipAddressId} objectType="IP_ADDRESS" objectId={ipAddressId} />}
          actions={
            <>
              <PermittedAction resource="ipam" action="update">
                {(pending) => (
                  <ButtonLink
                    disabled={pending}
                    variant="outline"
                    size="sm"
                    to="/ipam/ip-addresses/$ipAddressId/edit"
                    params={{ ipAddressId }}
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
                    to="/ipam/ip-addresses/$ipAddressId/delete"
                    params={{ ipAddressId }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </ButtonLink>
                )}
              </PermittedAction>
            </>
          }
        >
          <DetailTabs basePath={`/ipam/ip-addresses/${ipAddressId}`} tabs={IP_ADDRESS_TABS} />
        </PageHeader>
      )}
      {/* Stays mounted in every state: children own their not-found UI, and a remount refetches the shared query. */}
      <Outlet />
    </div>
  );
}
