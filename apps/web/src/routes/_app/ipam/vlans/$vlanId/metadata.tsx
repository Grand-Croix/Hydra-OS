import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/ipam/vlans/$vlanId');

export const Route = createFileRoute('/_app/ipam/vlans/$vlanId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: VlanMetadata,
});

function VlanMetadata() {
  const vlan = parentRoute.useLoaderData();
  return <MetadataFacts id={vlan.id} createdAt={vlan.createdAt} updatedAt={vlan.updatedAt} />;
}
