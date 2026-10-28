import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { IP_RANGE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { ipRangeBreadcrumb, ipRangeLabel } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { SummaryChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/ip-ranges/$ipRangeId')({
  staticData: {
    breadcrumb: ipRangeBreadcrumb,
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['ip-range', params.ipRangeId],
      queryFn: () => tsr.getIpRange.query({ params: { id: params.ipRangeId } }),
    });
    return response.status === 200 ? response.body : null;
  },
  component: IpRangeLayout,
  pendingComponent: IpamDetailLayoutSkeleton,
});

function IpRangeLayout() {
  const { ipRangeId } = Route.useParams();

  const { data, isPending } = tsr.getIpRange.useQuery({
    queryKey: ['ip-range', ipRangeId],
    queryData: { params: { id: ipRangeId } },
  });

  useDocumentTitle(data?.status === 200 ? ipRangeLabel(data.body) : 'IP Range Detail');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">IP range not found.</p>;
  }

  const ipRange = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={ipRangeLabel(ipRange)} />}
        description={ipRange.purpose ?? undefined}
        meta={
          <>
            <ClickToCopyString value={ipRange.id} />
            <IpamStatusBadge status={ipRange.status} />
            <SummaryChip kind="vrf" summary={ipRange.vrf} empty={null} />
          </>
        }
        tags={<TagsEditor key={ipRangeId} objectType="IP_RANGE" objectId={ipRangeId} />}
        actions={
          <>
            <ButtonLink variant="outline" size="sm" to="/ipam/ip-ranges/$ipRangeId/edit" params={{ ipRangeId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink variant="destructive" size="sm" to="/ipam/ip-ranges/$ipRangeId/delete" params={{ ipRangeId }}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </>
        }
      >
        <DetailTabs basePath={`/ipam/ip-ranges/${ipRangeId}`} tabs={IP_RANGE_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
