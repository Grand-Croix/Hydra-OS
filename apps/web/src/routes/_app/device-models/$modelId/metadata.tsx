import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/device-models/$modelId');

export const Route = createFileRoute('/_app/device-models/$modelId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: DeviceModelMetadata,
});

function DeviceModelMetadata() {
  const model = parentRoute.useLoaderData();
  if (!model) return null;

  return <MetadataFacts id={model.id} createdAt={model.createdAt} updatedAt={model.updatedAt} />;
}
