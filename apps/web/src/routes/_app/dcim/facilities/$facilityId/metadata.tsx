import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/facilities/$facilityId');

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: FacilityMetadata,
});

function FacilityMetadata() {
  const facility = parentRoute.useLoaderData();
  return <MetadataFacts id={facility.id} createdAt={facility.createdAt} updatedAt={facility.updatedAt} />;
}
