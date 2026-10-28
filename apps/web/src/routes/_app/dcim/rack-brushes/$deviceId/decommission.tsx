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
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE, invalidateRoleDevice } from '~/components/devices/device-roles';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/decommission')({
  staticData: { breadcrumb: 'Decommission' },
  component: DecommissionRackBrushRoute,
});

function DecommissionRackBrushRoute() {
  const { deviceId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { item: rtr, isPending: isLoading } = RACK_BRUSH_ROLE.useItem(deviceId);

  useDocumentTitle(rtr ? `Decommission ${rtr.name}` : 'Decommission Rack Brush');

  const { mutateAsync: decommissionRackBrush, isPending } = tsr.decommissionRackBrush.useMutation({
    meta: { successMessage: 'Rack brush decommissioned' },
  });

  const onClose = () => navigate({ to: '/dcim/rack-brushes/$deviceId', params: { deviceId } });

  const onDecommission = async () => {
    await decommissionRackBrush({ params: { deviceId }, body: {} });
    await invalidateRoleDevice(RACK_BRUSH_ROLE, queryClient, deviceId);
    navigate({ to: '/dcim/rack-brushes' });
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

  if (!rtr) {
    return (
      <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Rack Brush not found</AlertDialogTitle>
            <AlertDialogDescription>The rack brush could not be found.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  if (rtr.deletedAt) {
    return (
      <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Rack Brush already decommissioned</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{rtr.nickname || rtr.name}</strong> has already been decommissioned and cannot be decommissioned
              again.
            </AlertDialogDescription>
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
          <AlertDialogTitle>Decommission Rack Brush: {rtr.nickname || rtr.name}</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to decommission <strong>{rtr.nickname || rtr.name}</strong>? It will be removed from
            the active list.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDecommission} disabled={isPending}>
            {isPending ? 'Decommissioning...' : 'Decommission Rack Brush'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
