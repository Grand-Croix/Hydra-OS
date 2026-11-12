import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/bgp/peer-groups/$peerGroupId');

export const Route = createFileRoute('/_app/bgp/peer-groups/$peerGroupId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: BgpPeerGroupMetadata,
});

function BgpPeerGroupMetadata() {
  const group = parentRoute.useLoaderData();
  if (!group) return null;

  return (
    <MetadataFacts
      id={group.id}
      createdAt={group.createdAt}
      updatedAt={group.updatedAt}
      related={[{ label: 'Organization', id: group.organizationId }]}
    />
  );
}
