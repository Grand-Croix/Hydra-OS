import { zodResolver } from '@hookform/resolvers/zod';
import { DcimRackFaceSchema, type DcimRackAssignment } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import type { ReactNode } from 'react';
import { useForm, type Control } from 'react-hook-form';
import { z } from 'zod';
import { RACK_FACE_OPTIONS } from './rack-views';

const RackPlacementFormSchema = z.object({
  deviceId: z.string().min(1, 'Pick a device'),
  position: z.number().positive().multipleOf(0.5, 'Use whole or half units').optional(),
  face: DcimRackFaceSchema,
  heightU: z.number().int().min(0).max(1000).optional(),
});
export type RackPlacementForm = z.infer<typeof RackPlacementFormSchema>;

export interface RackPlacement {
  position: number | null;
  face: DcimRackAssignment['face'];
  heightU?: number;
}

interface RackPlacementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The placement being edited; without it the dialog racks a new device. */
  current?: { deviceId: string } & RackPlacement;
  devicePicker?: (control: Control<RackPlacementForm>) => ReactNode;
  /** Resolves true when the placement saved, so the dialog closes. */
  onSubmit: (deviceId: string, placement: RackPlacement) => Promise<boolean>;
}

export function RackPlacementDialog({
  open,
  onOpenChange,
  title,
  current,
  devicePicker,
  onSubmit,
}: RackPlacementDialogProps) {
  const { control, handleSubmit, reset, formState } = useForm<RackPlacementForm>({
    resolver: zodResolver(RackPlacementFormSchema),
    values: {
      deviceId: current?.deviceId ?? '',
      position: current?.position ?? undefined,
      face: current?.face ?? 'FRONT',
      heightU: current?.heightU,
    },
  });

  const submit = handleSubmit(async ({ deviceId, position, face, heightU }) => {
    if (await onSubmit(deviceId, { position: position ?? null, face, heightU })) {
      onOpenChange(false);
      reset();
    }
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !formState.isSubmitting && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Leave the position empty for a 0U device, such as a vertical PDU.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {devicePicker?.(control)}
          <FormNumberInput
            control={control}
            name="position"
            label="Position (U)"
            min={0.5}
            step={0.5}
            description="Lowest unit the device takes."
          />
          <FormSelect control={control} name="face" label="Face" options={RACK_FACE_OPTIONS} />
          <FormNumberInput
            control={control}
            name="heightU"
            label="Height (U)"
            min={0}
            description="Defaults to the device model height."
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <FormSubmitButton pending={formState.isSubmitting}>{current ? 'Save' : 'Rack device'}</FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
