import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Button } from '@repo/ui/components/button';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { tsr } from '~/lib/api';
import { useTerminationDialogNavigation } from '../-termination-dialog';
import { CircuitOverview } from '../../-overview';
import { useCircuit } from '../../../-use-circuit';
import { terminationOn } from '../../../../-circuit-cells';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/terminations/$side/delete')({
  staticData: { breadcrumb: 'Delete' },
  component: DeleteTerminationDialog,
});

function DeleteTerminationDialog() {
  const { circuitId, side } = Route.useParams();
  const { item: circuit } = useCircuit(circuitId);
  const { close, finish } = useTerminationDialogNavigation(circuitId);
  const { mutateAsync, isPending } = tsr.deleteCircuitTermination.useMutation({
    meta: { successMessage: `Termination ${side} deleted` },
  });

  if (!circuit) return null;
  const termination = terminationOn(circuit, side);
  if (!termination) throw notFound();

  const onDelete = async () => {
    await mutateAsync({ params: { circuitId, terminationId: termination.id }, body: {} });
    await finish();
  };

  return (
    <>
      <CircuitOverview />
      <AlertDialog open onOpenChange={(open) => !open && close()}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete termination {side}</AlertDialogTitle>
            <AlertDialogDescription>
              Side {side} of <strong>{circuit.cid}</strong> will show no termination until one is added again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={onDelete} disabled={isPending}>
              {isPending ? 'Deleting...' : 'Delete Termination'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
