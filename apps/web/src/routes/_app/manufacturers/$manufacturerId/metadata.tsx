import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/manufacturers/$manufacturerId');

export const Route = createFileRoute('/_app/manufacturers/$manufacturerId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ManufacturerMetadata,
});

function ManufacturerMetadata() {
  const manufacturer = parentRoute.useLoaderData();
  return <MetadataFacts id={manufacturer.id} createdAt={manufacturer.createdAt} updatedAt={manufacturer.updatedAt} />;
}
