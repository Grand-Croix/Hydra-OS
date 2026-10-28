import { createFileRoute, notFound } from '@tanstack/react-router';
import { tsr } from '~/lib/api';
import { TerminationDialog, useTerminationDialogNavigation } from '../-termination-dialog';
import { useCircuit } from '../../../-use-circuit';
import { terminationOn } from '../../../../-circuit-cells';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/terminations/$side/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditTerminationDialog,
});

function EditTerminationDialog() {
  const { circuitId, side } = Route.useParams();
  const { item: circuit } = useCircuit(circuitId);
  const { finish } = useTerminationDialogNavigation(circuitId);
  const { mutateAsync, isPending } = tsr.updateCircuitTermination.useMutation({
    meta: { successMessage: `Termination ${side} updated` },
  });

  if (!circuit) return null;
  const termination = terminationOn(circuit, side);
  if (!termination) throw notFound();

  return (
    <TerminationDialog
      key={termination.id}
      circuitId={circuitId}
      side={side}
      termination={termination}
      title={`Edit termination ${side}`}
      submitLabel="Save Changes"
      pending={isPending}
      onSubmit={async (body) => {
        await mutateAsync({ params: { circuitId, terminationId: termination.id }, body });
        await finish();
      }}
    />
  );
}
