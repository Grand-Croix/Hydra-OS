import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { IP_RANGE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { ipRangeBreadcrumb, ipRangeLabel } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { PermittedAction } from '~/components/permitted-action';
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

  const ipRange = data?.status === 200 ? data.body : null;

  useDocumentTitle(ipRange ? ipRangeLabel(ipRange) : 'IP Range Detail');

  return (
    <div className="space-y-6">
      {isPending && <IpamDetailLayoutSkeleton />}
      {!isPending && !ipRange && <p className="text-text-muted py-8 text-center">IP range not found.</p>}
      {ipRange && (
        <PageHeader
          title={<TypewriterText text={ipRangeLabel(ipRange)} />}
          description={ipRange.purpose ?? undefined}
          meta={
            <>
              <IpamStatusBadge status={ipRange.status} />
              <SummaryChip kind="vrf" summary={ipRange.vrf} empty={null} />
            </>
          }
          tags={<TagsEditor key={ipRangeId} objectType="IP_RANGE" objectId={ipRangeId} />}
          actions={
            <>
              <PermittedAction resource="ipam" action="update">
                {(pending) => (
                  <ButtonLink
                    disabled={pending}
                    variant="outline"
                    size="sm"
                    to="/ipam/ip-ranges/$ipRangeId/edit"
                    params={{ ipRangeId }}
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
                    to="/ipam/ip-ranges/$ipRangeId/delete"
                    params={{ ipRangeId }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </ButtonLink>
                )}
              </PermittedAction>
            </>
          }
        >
          <DetailTabs basePath={`/ipam/ip-ranges/${ipRangeId}`} tabs={IP_RANGE_TABS} />
        </PageHeader>
      )}
      {/* Stays mounted in every state: children own their not-found UI, and a remount refetches the shared query. */}
      <Outlet />
    </div>
  );
}
