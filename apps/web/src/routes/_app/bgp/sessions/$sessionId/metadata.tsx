import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/bgp/sessions/$sessionId');

export const Route = createFileRoute('/_app/bgp/sessions/$sessionId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: BgpSessionMetadata,
});

function BgpSessionMetadata() {
  const session = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={session.id}
      createdAt={session.createdAt}
      updatedAt={session.updatedAt}
      related={[
        { label: 'Organization', id: session.organizationId },
        { label: 'Device', id: session.deviceId },
        { label: 'Local ASN', id: session.localAsnId },
        { label: 'Remote ASN', id: session.remoteAsnId },
        { label: 'Local address', id: session.localAddressId },
        { label: 'Remote address', id: session.remoteAddressId },
        { label: 'Peer group', id: session.peerGroupId },
        { label: 'Prefix list in', id: session.prefixListInId },
        { label: 'Prefix list out', id: session.prefixListOutId },
      ]}
    />
  );
}
