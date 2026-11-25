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

export function EnableServiceUserDialog({ serviceUser, onClose }: { serviceUser: ServiceUser; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const { mutateAsync: enableServiceUser, isPending } = tsr.enableServiceUser.useMutation({
    meta: { silent: true },
  });

  const handleEnable = async () => {
    setError(undefined);
    try {
      await enableServiceUser({ params: { serviceUserId: serviceUser.id }, body: {} });
    } catch (enableError) {
      setError(unwrapErrorMessage(enableError, 'Failed to enable service user'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
    toast.success(`${serviceUser.name} enabled`);
    onClose();
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Enable Service User</AlertDialogTitle>
          <AlertDialogDescription>
            Enable <strong>{serviceUser.name}</strong>? Every API key it holds that has not expired authenticates again,
            including keys from before it was disabled.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-destructive text-sm">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button disabled={isPending} onClick={handleEnable}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Enable
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
