import { createFileRoute } from '@tanstack/react-router';
import { CircuitsTable } from '../../-circuits-table';

export const Route = createFileRoute('/_app/circuits/providers/$providerId/circuits')({
  staticData: { breadcrumb: 'Circuits' },
  component: ProviderCircuits,
});

function ProviderCircuits() {
  const { providerId } = Route.useParams();
  return <CircuitsTable filter={{ providerId }} />;
}
