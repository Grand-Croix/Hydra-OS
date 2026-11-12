import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/ipam/vrfs/$vrfId');

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: VrfMetadata,
});

function VrfMetadata() {
  const vrf = parentRoute.useLoaderData();
  if (!vrf) return null;

  return <MetadataFacts id={vrf.id} createdAt={vrf.createdAt} updatedAt={vrf.updatedAt} />;
}
