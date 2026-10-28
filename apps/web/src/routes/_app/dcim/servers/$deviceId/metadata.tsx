import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/servers/$deviceId');

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ServerMetadata,
});

function ServerMetadata() {
  const device = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={device.id}
      related={[
        { label: 'Zone', id: device.zoneId },
        { label: 'Supplier', id: device.tenant.id },
      ]}
      createdAt={device.createdAt}
      updatedAt={device.updatedAt}
      deletedAt={device.deletedAt}
    />
  );
}
