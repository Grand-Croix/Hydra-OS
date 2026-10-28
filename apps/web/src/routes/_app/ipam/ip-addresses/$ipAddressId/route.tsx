import type { IpAddress } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { IP_ADDRESS_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { getIpamStatusBadgeVariant } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId')({
  staticData: {
    breadcrumb: (data) => {
      const ipAddress = data as IpAddress | null;
      return ipAddress ? ipAddress.address : 'IP Address';
    },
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

  const { data, isPending } = tsr.getIpAddress.useQuery({
    queryKey: ['ip-address', ipAddressId],
    queryData: { params: { id: ipAddressId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.address : 'IP Address Detail');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!data || data.status !== 200) {
    return <p className="text-muted-foreground py-8 text-center">IP address not found.</p>;
  }

  const ipAddress = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={ipAddress.address} />}
        meta={
          <>
            <ClickToCopyString value={ipAddress.id} />
            <Badge variant={getIpamStatusBadgeVariant(ipAddress.status)}>{ipAddress.status}</Badge>
          </>
        }
        actions={
          <>
            <ButtonLink variant="outline" size="sm" to="/ipam/ip-addresses/$ipAddressId/edit" params={{ ipAddressId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink
              variant="destructive"
              size="sm"
              to="/ipam/ip-addresses/$ipAddressId/delete"
              params={{ ipAddressId }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </>
        }
      >
        <DetailTabs basePath={`/ipam/ip-addresses/${ipAddressId}`} tabs={IP_ADDRESS_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
