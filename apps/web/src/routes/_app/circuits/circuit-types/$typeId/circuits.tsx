import { createFileRoute } from '@tanstack/react-router';
import { CircuitsTable } from '../../-circuits-table';

export const Route = createFileRoute('/_app/circuits/circuit-types/$typeId/circuits')({
  staticData: { breadcrumb: 'Circuits' },
  component: CircuitTypeCircuits,
});

function CircuitTypeCircuits() {
  const { typeId } = Route.useParams();
  return <CircuitsTable filter={{ circuitTypeId: typeId }} />;
}
