import {
  OptionalRouteDistinguisherInputSchema,
  routeDistinguisherInputSchema,
  VrfNameSchema,
  type Vrf,
} from '@repo/api-client';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { ZoneCombobox } from '~/components/fk-comboboxes';

export const vrfFormSchema = z.object({
  name: VrfNameSchema,
  rd: OptionalRouteDistinguisherInputSchema,
  description: z.string(),
  zoneId: z.string().uuid().or(z.literal('')),
});

export type VrfFormData = z.infer<typeof vrfFormSchema>;

export function vrfEditFormSchema(storedRd: string | null) {
  return vrfFormSchema.extend({ rd: routeDistinguisherInputSchema(storedRd) });
}

export const emptyVrfForm: VrfFormData = { name: '', rd: '', description: '', zoneId: '' };

export function vrfFormValues(vrf: Vrf): VrfFormData {
  return { name: vrf.name, rd: vrf.rd ?? '', description: vrf.description ?? '', zoneId: vrf.zoneId ?? '' };
}

export function VrfFormFields({ control, vrf }: { control: Control<VrfFormData>; vrf?: Vrf }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput control={control} name="name" label="Name" />
      <FormInput control={control} name="rd" label="Route distinguisher" description="For example 65000:1" />
      <ZoneCombobox
        control={control}
        name="zoneId"
        noneLabel="None"
        seedOption={vrf?.zone ? { value: vrf.zone.id, label: vrf.zone.name } : undefined}
      />
      <div className="sm:col-span-2">
        <FormTextarea control={control} name="description" label="Description" />
      </div>
    </div>
  );
}
