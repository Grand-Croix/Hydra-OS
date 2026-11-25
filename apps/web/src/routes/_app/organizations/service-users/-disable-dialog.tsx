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

export function DisableServiceUserDialog({ serviceUser, onClose }: { serviceUser: ServiceUser; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const { mutateAsync: disableServiceUser, isPending } = tsr.disableServiceUser.useMutation({
    meta: { silent: true },
  });

  const handleDisable = async () => {
    setError(undefined);
    try {
      await disableServiceUser({ params: { serviceUserId: serviceUser.id }, body: {} });
    } catch (disableError) {
      setError(unwrapErrorMessage(disableError, 'Failed to disable service user'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
    toast.success(`${serviceUser.name} disabled`);
    onClose();
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disable Service User</AlertDialogTitle>
          <AlertDialogDescription>
            Disable <strong>{serviceUser.name}</strong>? Requests made with any of its API keys fail immediately. You
            can enable it again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-destructive text-sm">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={isPending} onClick={handleDisable}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Disable
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
