import { createFileRoute } from '@tanstack/react-router';
import { CircuitOverview } from './-overview';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/')({
  component: CircuitOverview,
});
