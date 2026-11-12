import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { useProvider } from '../-panel';

const parentRoute = getRouteApi('/_app/circuits/providers/$providerId');

export const Route = createFileRoute('/_app/circuits/providers/$providerId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ProviderMetadata,
});

function ProviderMetadata() {
  const { providerId } = parentRoute.useParams();
  const { item: provider } = useProvider(providerId);
  if (!provider) return null;
  return <MetadataFacts id={provider.id} createdAt={provider.createdAt} updatedAt={provider.updatedAt} />;
}
