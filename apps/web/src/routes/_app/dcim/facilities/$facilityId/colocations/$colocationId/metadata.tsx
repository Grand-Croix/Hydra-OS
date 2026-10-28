import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/facilities/$facilityId/colocations/$colocationId');

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/$colocationId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ColocationMetadata,
});

function ColocationMetadata() {
  const colocation = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={colocation.id}
      related={[{ label: 'Facility', id: colocation.facility.id }]}
      createdAt={colocation.createdAt}
      updatedAt={colocation.updatedAt}
    />
  );
}
