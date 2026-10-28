import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import type { PeerGroupFormData } from './-peer-group-form';

export function PeerGroupFormFields({ control }: { control: Control<PeerGroupFormData> }) {
  return (
    <>
      <FormInput
        control={control}
        name="name"
        label="Name"
        description="Sessions sharing one policy join this group, e.g. dal1-ark-peer-group."
      />
      <FormTextarea control={control} name="description" label="Description" rows={3} />
    </>
  );
}
