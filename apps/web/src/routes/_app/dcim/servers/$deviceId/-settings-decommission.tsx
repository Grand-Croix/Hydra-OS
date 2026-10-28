import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';

import type { Server } from '@repo/api-client';
import { Alert, AlertDescription } from '@repo/ui/components/alert';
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { tsr } from '~/lib/api';
import { LIFECYCLE_JOBS_KEY } from '~/lib/query-keys';

export function DecommissionSection({ device }: { device: Server }) {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [openDialog, setOpenDialog] = useState(false);

  const { mutateAsync: decommissionDevice, isPending } = tsr.decommissionServer.useMutation({
    meta: { successMessage: 'Server has been decommissioned successfully' },
  });

  const hasActiveRental = !!device.deployment;
  const hasActiveInvite = !!device.reservationInvite;
  const isButtonDisabled = hasActiveRental || hasActiveInvite;

  const getDisabledReason = () => {
    if (hasActiveRental && hasActiveInvite) {
      return 'Cannot decommission server with active rental and reservation invite';
    }
    if (hasActiveRental) {
      return 'Cannot decommission server with active rental';
    }
    if (hasActiveInvite) {
      return 'Cannot decommission server with active reservation invite';
    }
    return '';
  };

  const onDecommission = async () => {
    await decommissionDevice({
      params: { deviceId: device.id },
      body: {},
    });

    queryClient.removeQueries({ queryKey: ['server', device.id] });
    void queryClient.invalidateQueries({ queryKey: LIFECYCLE_JOBS_KEY });
    await router.invalidate();
    navigate({
      to: '/dcim/servers/$deviceId',
      params: { deviceId: device.id },
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Trash2 className="h-5 w-5" />
          Decommission Server
        </CardTitle>
        <CardDescription>
          This action is not reversible. All information related to this server will be deleted permanently.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isButtonDisabled && (
          <Alert variant="warning">
            <AlertDescription>{getDisabledReason()}</AlertDescription>
          </Alert>
        )}
        <Button
          variant="destructive"
          onClick={() => !isButtonDisabled && setOpenDialog(true)}
          disabled={isButtonDisabled}
        >
          Decommission Server
        </Button>
      </CardContent>

      <AlertDialog open={openDialog} onOpenChange={setOpenDialog}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Decommission Server</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="text-destructive font-semibold">
                You are about to decommission your server, this action is not reversible.
              </span>{' '}
              All information related to this server will be deleted permanently.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={onDecommission} disabled={isPending}>
              {isPending ? 'Decommissioning...' : 'Decommission Server'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
