import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';
import { TerminationDialog, useTerminationDialogNavigation } from '../-termination-dialog';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/terminations/$side/create')({
  staticData: { breadcrumb: 'Add' },
  component: CreateTerminationDialog,
});

function CreateTerminationDialog() {
  const { circuitId, side } = Route.useParams();
  const { finish } = useTerminationDialogNavigation(circuitId);
  const { mutateAsync, isPending } = tsr.createCircuitTermination.useMutation({
    meta: { successMessage: `Termination ${side} added` },
  });

  return (
    <TerminationDialog
      circuitId={circuitId}
      side={side}
      title={`Add termination ${side}`}
      submitLabel="Add Termination"
      pending={isPending}
      onSubmit={async (body) => {
        await mutateAsync({ params: { circuitId }, body: { ...body, termSide: side } });
        await finish();
      }}
    />
  );
}
