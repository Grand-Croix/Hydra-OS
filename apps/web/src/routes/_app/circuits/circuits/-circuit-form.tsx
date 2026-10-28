import { CircuitStatusSchema, type Circuit } from '@repo/api-client';
import { CIRCUIT_STATUS_OPTIONS } from '@repo/domain-ui/components/circuit-badges';
import { FormDatePicker } from '@repo/ui/form/form-datepicker';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { CircuitTypeCombobox, ProviderCombobox } from '~/components/fk-comboboxes';

export const circuitFormSchema = z
  .object({
    cid: z.string().trim().min(1, 'CID is required'),
    status: CircuitStatusSchema,
    providerId: z.string().min(1, 'Provider is required'),
    circuitTypeId: z.string().min(1, 'Circuit type is required'),
    installDate: z.string(),
    terminationDate: z.string(),
    commitRate: z.number().int().positive('Commit rate must be greater than zero').optional(),
    description: z.string(),
    comments: z.string(),
  })
  .refine((data) => !data.installDate || !data.terminationDate || data.terminationDate >= data.installDate, {
    message: 'Termination date cannot be before the install date',
    path: ['terminationDate'],
  });
export type CircuitFormData = z.infer<typeof circuitFormSchema>;

const isoDate = (date: Date | null) => (date ? new Date(date).toISOString() : '');

export function circuitFormValues(circuit?: Circuit): CircuitFormData {
  return {
    cid: circuit?.cid ?? '',
    status: circuit?.status ?? 'ACTIVE',
    providerId: circuit?.providerId ?? '',
    circuitTypeId: circuit?.circuitTypeId ?? '',
    installDate: isoDate(circuit?.installDate ?? null),
    terminationDate: isoDate(circuit?.terminationDate ?? null),
    commitRate: circuit?.commitRate ?? undefined,
    description: circuit?.description ?? '',
    comments: circuit?.comments ?? '',
  };
}

export function toCircuitBody(data: CircuitFormData) {
  return {
    cid: data.cid,
    status: data.status,
    providerId: data.providerId,
    circuitTypeId: data.circuitTypeId,
    installDate: data.installDate ? new Date(data.installDate) : null,
    terminationDate: data.terminationDate ? new Date(data.terminationDate) : null,
    commitRate: data.commitRate ?? null,
    description: data.description || null,
    comments: data.comments || null,
  };
}

export function CircuitFormFields({ control, circuit }: { control: Control<CircuitFormData>; circuit?: Circuit }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput control={control} name="cid" label="CID" description="Circuit ID assigned by the provider" />
      <FormSelect control={control} name="status" label="Status" options={CIRCUIT_STATUS_OPTIONS} />
      <ProviderCombobox
        control={control}
        name="providerId"
        seedOption={circuit ? { value: circuit.provider.id, label: circuit.provider.name } : undefined}
      />
      <CircuitTypeCombobox
        control={control}
        name="circuitTypeId"
        seedOption={circuit ? { value: circuit.circuitType.id, label: circuit.circuitType.name } : undefined}
      />
      <FormDatePicker control={control} name="installDate" label="Install date" />
      <FormDatePicker control={control} name="terminationDate" label="Termination date" />
      <FormNumberInput control={control} name="commitRate" label="Commit rate" description="In Kbps" />
      <FormTextarea control={control} name="description" label="Description" className="sm:col-span-2" />
      <FormTextarea control={control} name="comments" label="Comments" className="sm:col-span-2" />
    </div>
  );
}
