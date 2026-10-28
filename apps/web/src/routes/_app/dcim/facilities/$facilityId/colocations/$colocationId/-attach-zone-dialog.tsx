import { zodResolver } from '@hookform/resolvers/zod';
import { ColocationZoneAttachConflictSchema, type ColocationZoneAttachConflict } from '@repo/api-client';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { isRecord } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ZoneCombobox } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';
import { invalidateColocationZones } from './-invalidate-colocation-zones';

const attachFormSchema = z.object({ zoneId: z.string().min(1, 'Zone is required') });
type AttachFormData = z.infer<typeof attachFormSchema>;

function asAttachConflict(error: unknown): ColocationZoneAttachConflict | null {
  if (!isRecord(error) || error.status !== 409) return null;
  const parsed = ColocationZoneAttachConflictSchema.safeParse(error.body);
  return parsed.success ? parsed.data : null;
}

export function AttachZoneDialog({
  facilityId,
  colocationId,
  onClose,
}: {
  facilityId: string;
  colocationId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [conflict, setConflict] = useState<ColocationZoneAttachConflict | null>(null);

  const form = useForm<AttachFormData>({
    resolver: zodResolver(attachFormSchema),
    defaultValues: { zoneId: '' },
  });

  const { mutateAsync, isPending } = tsr.attachColocationZone.useMutation({
    meta: { successMessage: 'Zone attached' },
  });

  const attach = async (values: AttachFormData, confirmMove: boolean) => {
    try {
      await mutateAsync({
        params: { facilityId, colocationId },
        body: { zoneId: values.zoneId, ...(confirmMove ? { confirmMove: true } : {}) },
      });
    } catch (error) {
      // An unconfirmed move is the expected 409: swap the form for the confirmation prompt.
      const conflictBody = asAttachConflict(error);
      if (conflictBody) {
        setConflict(conflictBody);
        return;
      }
      throw error;
    }
    await invalidateColocationZones(queryClient, facilityId, colocationId);
    onClose();
  };

  const onSubmit = form.handleSubmit((values) => attach(values, false));

  // The prompt stays up for the whole move so a failed retry never strands the user on the form.
  const confirmMove = async () => {
    try {
      await attach(form.getValues(), true);
    } catch {
      // Already toasted by the global mutation onError; the prompt stays open to retry.
    }
  };

  return (
    <>
      <Dialog open={!conflict} onOpenChange={(open) => !open && !isPending && onClose()}>
        <DialogContent className="sm:max-w-[560px]">
          <form onSubmit={onSubmit}>
            <DialogHeader>
              <DialogTitle>Attach Zone</DialogTitle>
              <DialogDescription>
                Link one of your zones to this colocation. A zone already attached elsewhere asks for confirmation.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <ZoneCombobox control={form.control} name="zoneId" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
                Cancel
              </Button>
              <FormSubmitButton pending={isPending}>Attach Zone</FormSubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!conflict} onOpenChange={(open) => !open && !isPending && setConflict(null)}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Move this zone?</AlertDialogTitle>
            <AlertDialogDescription>
              This zone is currently attached to <strong>{conflict?.colocationName}</strong>
              {conflict?.facility ? ` in ${conflict.facility.name}` : ''}. Moving it here removes it from there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <Button onClick={confirmMove} disabled={isPending}>
              {isPending ? 'Moving…' : 'Move Zone'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
