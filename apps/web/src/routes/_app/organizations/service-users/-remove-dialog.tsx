import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { ServiceUser } from '@repo/api-client';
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
import { unwrapErrorMessage } from '@repo/utils';
import { tsr } from '~/lib/api';

export function RemoveServiceUserDialog({ serviceUser, onClose }: { serviceUser: ServiceUser; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const { mutateAsync: removeServiceUser, isPending } = tsr.removeServiceUser.useMutation({
    meta: { silent: true },
  });

  const handleRemove = async () => {
    setError(undefined);
    try {
      await removeServiceUser({ params: { serviceUserId: serviceUser.id }, body: {} });
    } catch (removeError) {
      setError(unwrapErrorMessage(removeError, 'Failed to remove service user'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
    toast.success(`${serviceUser.name} removed`);
    onClose();
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove Service User</AlertDialogTitle>
          <AlertDialogDescription>
            Remove <strong>{serviceUser.name}</strong>? Its API keys are deleted and requests made with them fail
            immediately. It leaves the organization and cannot be restored.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-destructive text-sm">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={isPending} onClick={handleRemove}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
