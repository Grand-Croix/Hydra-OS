import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/circuits/provider-networks/$networkId');

export const Route = createFileRoute('/_app/circuits/provider-networks/$networkId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ProviderNetworkMetadata,
});

function ProviderNetworkMetadata() {
  const network = parentRoute.useLoaderData();
  return <MetadataFacts id={network.id} createdAt={network.createdAt} updatedAt={network.updatedAt} />;
}
