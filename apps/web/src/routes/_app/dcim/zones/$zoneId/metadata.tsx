import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/zones/$zoneId');

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ZoneMetadata,
});

function ZoneMetadata() {
  const zone = parentRoute.useLoaderData();
  return <MetadataFacts id={zone.id} createdAt={zone.createdAt} updatedAt={zone.updatedAt} />;
}
