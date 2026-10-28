import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/circuits/circuit-types/$typeId');

export const Route = createFileRoute('/_app/circuits/circuit-types/$typeId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: CircuitTypeMetadata,
});

function CircuitTypeMetadata() {
  const circuitType = parentRoute.useLoaderData();
  return <MetadataFacts id={circuitType.id} createdAt={circuitType.createdAt} updatedAt={circuitType.updatedAt} />;
}
