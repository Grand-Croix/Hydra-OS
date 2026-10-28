import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import type { ColocationFormData, FacilityFormData } from './-facility-form';

export function FacilityFormFields({ control }: { control: Control<FacilityFormData> }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormInput control={control} name="name" label="Name" />
        <FormInput
          control={control}
          name="operator"
          label="Operator"
          description="Entity that runs the site, when it differs from the facility name."
        />
      </div>
      <FormInput control={control} name="website" label="Website" placeholder="https://example.com" />
      <FormTextarea control={control} name="notes" label="Notes" rows={3} />
    </>
  );
}

export function ColocationFormFields({ control }: { control: Control<ColocationFormData> }) {
  return (
    <>
      <FormInput control={control} name="name" label="Name" />
      <FormTextarea control={control} name="notes" label="Notes" rows={3} />
    </>
  );
}
