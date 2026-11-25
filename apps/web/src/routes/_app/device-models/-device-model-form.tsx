import { AirflowSchema, type CreateDeviceModelRequest, type DeviceModel } from '@repo/api-client';
import { AIRFLOW_OPTIONS } from '@repo/domain-ui/components/device-views';
import { FormCheckbox } from '@repo/ui/form/form-checkbox';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { ManufacturerCombobox } from '~/components/fk-comboboxes';

export const deviceModelFormSchema = z.object({
  manufacturerId: z.string().uuid('Manufacturer is required'),
  model: z.string().trim().min(1, 'Model is required'),
  formFactor: z.string(),
  description: z.string(),
  isFullDepth: z.boolean(),
  heightU: z.number().int().min(0).optional(),
  maxPowerW: z.number().int().min(0).optional(),
  airflow: z.union([z.literal(''), AirflowSchema]),
});

export type DeviceModelFormData = z.infer<typeof deviceModelFormSchema>;

export function deviceModelFormValues(model?: DeviceModel): DeviceModelFormData {
  return {
    manufacturerId: model?.manufacturer.id ?? '',
    model: model?.model ?? '',
    formFactor: model?.formFactor ?? '',
    description: model?.description ?? '',
    isFullDepth: model?.isFullDepth ?? true,
    heightU: model?.heightU ?? undefined,
    maxPowerW: model?.maxPowerW ?? undefined,
    airflow: model?.airflow ?? '',
  };
}

export function deviceModelRequestBody(data: DeviceModelFormData): CreateDeviceModelRequest {
  return {
    manufacturerId: data.manufacturerId,
    model: data.model,
    formFactor: data.formFactor || null,
    description: data.description || null,
    isFullDepth: data.isFullDepth,
    heightU: data.heightU ?? null,
    maxPowerW: data.maxPowerW ?? null,
    airflow: data.airflow || null,
  };
}

export function DeviceModelFields({
  control,
  manufacturer,
}: {
  control: Control<DeviceModelFormData>;
  manufacturer?: DeviceModel['manufacturer'];
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <ManufacturerCombobox
          control={control}
          name="manufacturerId"
          seedOption={manufacturer ? { value: manufacturer.id, label: manufacturer.name } : undefined}
        />
        <FormInput control={control} name="model" label="Model" />
        <FormInput control={control} name="formFactor" label="Form factor" description="e.g. 1U, 2U, blade" />
        <FormNumberInput control={control} name="heightU" label="Height (U)" min={0} />
        <FormNumberInput control={control} name="maxPowerW" label="Max power (W)" min={0} />
        <FormSelect
          control={control}
          name="airflow"
          label="Airflow"
          options={AIRFLOW_OPTIONS}
          placeholder="Unknown"
          description="Direction air moves through the chassis"
          clearable
        />
        <FormCheckbox
          control={control}
          name="isFullDepth"
          label="Full depth"
          description="Occupies the full depth of a rack"
        />
      </div>
      <FormTextarea control={control} name="description" label="Description" />
    </>
  );
}
