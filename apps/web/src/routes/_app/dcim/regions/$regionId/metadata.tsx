import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/regions/$regionId');

export const Route = createFileRoute('/_app/dcim/regions/$regionId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RegionMetadata,
});

function RegionMetadata() {
  const region = parentRoute.useLoaderData();
  return <MetadataFacts id={region.id} createdAt={region.createdAt} updatedAt={region.updatedAt} />;
}
