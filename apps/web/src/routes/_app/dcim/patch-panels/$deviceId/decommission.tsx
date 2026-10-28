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
import { PATCH_PANEL_ROLE, invalidateRoleDevice } from '~/components/devices/device-roles';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/decommission')({
  staticData: { breadcrumb: 'Decommission' },
  component: DecommissionPatchPanelRoute,
});

function DecommissionPatchPanelRoute() {
  const { deviceId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { item: rtr, isPending: isLoading } = PATCH_PANEL_ROLE.useItem(deviceId);

  useDocumentTitle(rtr ? `Decommission ${rtr.name}` : 'Decommission Patch Panel');

  const { mutateAsync: decommissionPatchPanel, isPending } = tsr.decommissionPatchPanel.useMutation({
    meta: { successMessage: 'Patch panel decommissioned' },
  });

  const onClose = () => navigate({ to: '/dcim/patch-panels/$deviceId', params: { deviceId } });

  const onDecommission = async () => {
    await decommissionPatchPanel({ params: { deviceId }, body: {} });
    await invalidateRoleDevice(PATCH_PANEL_ROLE, queryClient, deviceId);
    navigate({ to: '/dcim/patch-panels' });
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
            <AlertDialogTitle>Patch Panel not found</AlertDialogTitle>
            <AlertDialogDescription>The patch panel could not be found.</AlertDialogDescription>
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
            <AlertDialogTitle>Patch Panel already decommissioned</AlertDialogTitle>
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
          <AlertDialogTitle>Decommission Patch Panel: {rtr.nickname || rtr.name}</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to decommission <strong>{rtr.nickname || rtr.name}</strong>? It will be removed from
            the active list.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDecommission} disabled={isPending}>
            {isPending ? 'Decommissioning...' : 'Decommission Patch Panel'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
