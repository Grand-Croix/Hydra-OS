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
import { Skeleton } from '@repo/ui/components/skeleton';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { CABLED_PORT_DELETE_MESSAGE, MAPPED_REAR_PORT_DELETE_MESSAGE } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { CascadeDeleteButton, CascadeDeleteOffer } from '~/components/cascade-delete-offer';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/rear-ports/$portId/delete')({
  staticData: { breadcrumb: 'Delete' },
  component: DeleteRearPortRoute,
});

function DeleteRearPortRoute() {
  const { portId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isPending: isLoading } = tsr.getDcimRearPort.useQuery({
    queryKey: ['dcim-rear-port', portId],
    queryData: { params: { id: portId } },
  });

  const port = data?.status === 200 ? data.body : null;
  const inUse = port !== null && (port.cable !== null || port.frontPorts.length > 0);

  const { data: impactData } = tsr.getDcimPortDeleteImpact.useQuery({
    queryKey: ['dcim-port-delete-impact', 'rear-port', portId],
    queryData: { params: { portType: 'rear-port', portId } },
    enabled: inUse,
  });
  const impact = impactData?.status === 200 ? impactData.body : undefined;

  useDocumentTitle(port ? `Delete ${port.name}` : 'Delete Rear Port');

  const { mutateAsync: deletePort, isPending } = tsr.deleteDcimRearPort.useMutation({
    meta: { successMessage: 'Rear port deleted' },
  });

  const onClose = () => {
    navigate({ to: '/dcim/rear-ports/$portId', params: { portId } });
  };

  const onDelete = async (force = false) => {
    try {
      await deletePort({
        params: { id: portId },
        body: {},
        query: force ? { force: true } : {},
      });
    } catch {
      await queryClient.invalidateQueries({ queryKey: ['dcim-rear-port', portId] });
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['dcim-rear-ports'] });
    navigate({ to: '/dcim/rear-ports' });
  };

  if (isLoading) {
    return (
      <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <Skeleton className="h-24" />
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  if (!port) {
    return (
      <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Rear port not found</AlertDialogTitle>
            <AlertDialogDescription>The rear port could not be found.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Rear Port: {port.name}</AlertDialogTitle>
          <AlertDialogDescription>
            {port.cable ? (
              CABLED_PORT_DELETE_MESSAGE
            ) : port.frontPorts.length > 0 ? (
              MAPPED_REAR_PORT_DELETE_MESSAGE
            ) : (
              <>
                Are you sure you want to delete <strong>{port.name}</strong>? This action cannot be undone.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {inUse && <CascadeDeleteOffer impact={impact} noun="port" />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={() => onDelete()} disabled={isPending || inUse}>
            {isPending ? 'Deleting...' : 'Delete Rear Port'}
          </Button>
          {inUse && <CascadeDeleteButton impact={impact} isPending={isPending} onConfirm={() => onDelete(true)} />}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
