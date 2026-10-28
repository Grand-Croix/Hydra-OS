import type { ColocationZone } from '@repo/api-client';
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
import { useQueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';
import { invalidateColocationZones } from './-invalidate-colocation-zones';

export function DetachZoneDialog({
  facilityId,
  colocationId,
  zone,
  onClose,
}: {
  facilityId: string;
  colocationId: string;
  zone: ColocationZone;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();

  const { mutateAsync, isPending } = tsr.detachColocationZone.useMutation({
    meta: { successMessage: 'Zone detached' },
  });

  const onDetach = async () => {
    await mutateAsync({ params: { facilityId, colocationId, zoneId: zone.id }, body: {} });
    await invalidateColocationZones(queryClient, facilityId, colocationId);
    onClose();
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Detach zone</AlertDialogTitle>
          <AlertDialogDescription>
            Remove <strong>{zone.name}</strong> from this colocation? The zone itself is unaffected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDetach} disabled={isPending}>
            {isPending ? 'Detaching…' : 'Detach'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
