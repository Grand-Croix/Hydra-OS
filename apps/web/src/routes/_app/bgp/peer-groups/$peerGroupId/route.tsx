import type { BgpPeerGroup } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { BGP_PEER_GROUP_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/bgp/peer-groups/$peerGroupId')({
  staticData: { breadcrumb: (data) => (data as BgpPeerGroup)?.name ?? 'Peer Group' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['bgp-peer-group', params.peerGroupId],
      queryFn: () => tsr.getBgpPeerGroup.query({ params: { id: params.peerGroupId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load BGP peer group');
    return response.body;
  },
  component: BgpPeerGroupLayout,
});

function BgpPeerGroupLayout() {
  const { peerGroupId } = Route.useParams();

  const { data, isPending } = tsr.getBgpPeerGroup.useQuery({
    queryKey: ['bgp-peer-group', peerGroupId],
    queryData: { params: { id: peerGroupId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Peer Group Detail');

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
    return <p className="text-text-muted py-8 text-center">BGP peer group not found.</p>;
  }

  const group = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={group.name} />}
        description={group.description ?? undefined}
        meta={
          <>
            <ClickToCopyString value={group.id} />
            <Badge variant="secondary">Sessions {group.sessionCount}</Badge>
          </>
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
      <Outlet />
    </div>
  );
}
