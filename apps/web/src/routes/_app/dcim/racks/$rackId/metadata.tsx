import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/racks/$rackId');

export const Route = createFileRoute('/_app/dcim/racks/$rackId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RackMetadata,
});

function RackMetadata() {
  const rack = parentRoute.useLoaderData();
  if (!rack) return null;

  return (
    <MetadataFacts
      id={rack.id}
      createdAt={rack.createdAt}
      updatedAt={rack.updatedAt}
      related={[
        { label: 'Zone', id: rack.zone.id },
        { label: 'Region', id: rack.zone.region?.id ?? null },
        { label: 'Organization', id: rack.organization?.id ?? null },
        { label: 'Role', id: rack.role?.id ?? null },
      ]}
    />
  );
}
