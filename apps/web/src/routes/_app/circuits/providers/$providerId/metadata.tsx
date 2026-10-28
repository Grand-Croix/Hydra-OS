import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/circuits/providers/$providerId');

export const Route = createFileRoute('/_app/circuits/providers/$providerId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ProviderMetadata,
});

function ProviderMetadata() {
  const provider = parentRoute.useLoaderData();
  return <MetadataFacts id={provider.id} createdAt={provider.createdAt} updatedAt={provider.updatedAt} />;
}
