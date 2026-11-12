import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { useCircuitType } from '../-panel';

const parentRoute = getRouteApi('/_app/circuits/circuit-types/$typeId');

export const Route = createFileRoute('/_app/circuits/circuit-types/$typeId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: CircuitTypeMetadata,
});

function CircuitTypeMetadata() {
  const { typeId } = parentRoute.useParams();
  const { item: circuitType } = useCircuitType(typeId);
  if (!circuitType) return null;
  return <MetadataFacts id={circuitType.id} createdAt={circuitType.createdAt} updatedAt={circuitType.updatedAt} />;
}
