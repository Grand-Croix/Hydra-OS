import type { BgpPeerGroup } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { BGP_PEER_GROUP_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { ArrowLeftRight, Pencil, Trash2 } from 'lucide-react';
import { tsr } from '~/lib/api';
import { loadDetailItem } from '~/lib/load-detail';

export const Route = createFileRoute('/_app/bgp/peer-groups/$peerGroupId')({
  staticData: { breadcrumb: (data) => (data as BgpPeerGroup | null)?.name ?? 'Peer Group' },
  loader: ({ context: { queryClient }, params }) =>
    loadDetailItem(queryClient, 'BGP peer group', {
      queryKey: ['bgp-peer-group', params.peerGroupId],
      queryFn: () => tsr.getBgpPeerGroup.query({ params: { id: params.peerGroupId } }),
    }),
  component: BgpPeerGroupLayout,
});

function BgpPeerGroupLayout() {
  const { peerGroupId } = Route.useParams();

  const { data, isPending } = tsr.getBgpPeerGroup.useQuery({
    queryKey: ['bgp-peer-group', peerGroupId],
    queryData: { params: { id: peerGroupId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Peer Group Detail');

  const group = data?.status === 200 ? data.body : null;

  return (
    <div className="space-y-6">
      {isPending && (
        <>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-96" />
          <Skeleton className="h-64 w-full" />
        </>
      )}
      {!isPending && !group && <p className="text-text-muted py-8 text-center">BGP peer group not found.</p>}
      {!isPending && group && (
        <PageHeader
          variant="detail"
          title={<TypewriterText text={group.name} />}
          description={group.description}
          facts={
            <HeaderFactLink
              to="/bgp/peer-groups/$peerGroupId/sessions"
              params={{ peerGroupId }}
              label="Sessions"
              icon={ArrowLeftRight}
            >
              {group.sessionCount}
            </HeaderFactLink>
          }
          actions={
            <>
              <ButtonLink variant="outline" size="sm" to="/bgp/peer-groups/$peerGroupId/edit" params={{ peerGroupId }}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
              <ButtonLink
                variant="destructive"
                size="sm"
                to="/bgp/peer-groups/$peerGroupId/delete"
                params={{ peerGroupId }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            </>
          }
        >
          <DetailTabs basePath={`/bgp/peer-groups/${peerGroupId}`} tabs={BGP_PEER_GROUP_TABS} />
        </PageHeader>
      )}
      <Outlet />
    </div>
  );
}
