import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { useCircuit } from '../-use-circuit';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: CircuitMetadata,
});

function CircuitMetadata() {
  const { circuitId } = Route.useParams();
  const { item: circuit } = useCircuit(circuitId);
  if (!circuit) return null;
  return <MetadataFacts id={circuit.id} createdAt={circuit.createdAt} updatedAt={circuit.updatedAt} />;
}
