import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/ipam/vlan-groups/$vlanGroupId');

export const Route = createFileRoute('/_app/ipam/vlan-groups/$vlanGroupId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: VlanGroupMetadata,
});

function VlanGroupMetadata() {
  const group = parentRoute.useLoaderData();
  return <MetadataFacts id={group.id} createdAt={group.createdAt} updatedAt={group.updatedAt} />;
}
