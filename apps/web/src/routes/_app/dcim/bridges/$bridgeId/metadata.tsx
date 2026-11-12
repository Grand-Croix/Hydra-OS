import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/bridges/$bridgeId');

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: BridgeMetadata,
});

function BridgeMetadata() {
  const bridge = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={bridge.id}
      related={[{ label: 'Zone', id: bridge.zone?.id ?? null }]}
      createdAt={bridge.created_at}
      updatedAt={bridge.updated_at}
    />
  );
}
