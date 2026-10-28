import { BGP_FAMILY_OPTIONS } from '@repo/domain-ui/components/bgp-badges';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import type { PrefixListFormData } from './-prefix-list-form';

export function PrefixListFormFields({ control }: { control: Control<PrefixListFormData> }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormInput control={control} name="name" label="Name" />
        <FormSelect
          control={control}
          name="family"
          label="Address family"
          options={BGP_FAMILY_OPTIONS}
          placeholder="Unclassified"
          clearable
          description="Every rule prefix must belong to this family once set."
        />
      </div>
      <FormTextarea control={control} name="description" label="Description" rows={3} />
    </>
  );
}
