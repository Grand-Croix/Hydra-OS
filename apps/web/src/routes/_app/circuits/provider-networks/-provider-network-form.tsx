import type { ProviderNetwork } from '@repo/api-client';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { ProviderCombobox } from '~/components/fk-comboboxes';

export const providerNetworkFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  providerId: z.string().min(1, 'Provider is required'),
  description: z.string(),
  comments: z.string(),
});
export type ProviderNetworkFormData = z.infer<typeof providerNetworkFormSchema>;

export function providerNetworkFormValues(network?: ProviderNetwork): ProviderNetworkFormData {
  return {
    name: network?.name ?? '',
    providerId: network?.providerId ?? '',
    description: network?.description ?? '',
    comments: network?.comments ?? '',
  };
}

export function toProviderNetworkBody(data: ProviderNetworkFormData) {
  return {
    name: data.name,
    providerId: data.providerId,
    description: data.description || null,
    comments: data.comments || null,
  };
}

export function ProviderNetworkFormFields({
  control,
  network,
}: {
  control: Control<ProviderNetworkFormData>;
  network?: ProviderNetwork;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput control={control} name="name" label="Name" description="Unique within the provider" />
      <ProviderCombobox
        control={control}
        name="providerId"
        seedOption={network ? { value: network.provider.id, label: network.provider.name } : undefined}
      />
      <FormTextarea control={control} name="description" label="Description" className="sm:col-span-2" />
      <FormTextarea control={control} name="comments" label="Comments" className="sm:col-span-2" />
    </div>
  );
}
