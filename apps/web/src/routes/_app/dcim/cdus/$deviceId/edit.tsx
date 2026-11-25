import { zodResolver } from '@hookform/resolvers/zod';
import { AirflowSchema, type Cdu, CduPowerStatusSchema } from '@repo/api-client';
import { AIRFLOW_OPTIONS } from '@repo/domain-ui/components/device-views';
import { powerStatusOptions } from '@repo/domain-ui/enum-options';
import {
  deviceCoreFormSchema,
  deviceCoreFormValues,
  deviceCoreUpdateBody,
  DeviceEditForm,
} from '@repo/domain-ui/form/device-core-form';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { createFileRoute } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { CDU_ROLE } from '~/components/devices/device-roles';
import { RoleDeviceEditPage, useRoleDeviceEdit } from '~/components/devices/role-device-edit';
import { tsr } from '~/lib/api';

const wholeNumber = z.string().regex(/^\d*$/, 'Must be a whole number, or empty to clear');
const decimalNumber = z.string().regex(/^(\d+(\.\d*)?|\.\d+)?$/, 'Must be a number');

const POWER_OPTIONS = powerStatusOptions(CduPowerStatusSchema);

const editSchema = deviceCoreFormSchema.extend({
  coolantType: z.string(),
  ratedFlowRateLpm: decimalNumber,
  ratedThermalCapacityKw: wholeNumber,
  airflow: AirflowSchema,
  powerStatus: z.union([z.literal(''), CduPowerStatusSchema]),
});

type EditFormData = z.infer<typeof editSchema>;

const toNumber = (value: string) => (value.trim() === '' ? null : Number(value));

export const Route = createFileRoute('/_app/dcim/cdus/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditCduPage,
});

function EditCduPage() {
  const { deviceId } = Route.useParams();
  return (
    <RoleDeviceEditPage config={CDU_ROLE} deviceId={deviceId}>
      {(device) => <CduEditForm device={device} />}
    </RoleDeviceEditPage>
  );
}

function formValues(device: Cdu): EditFormData {
  return {
    ...deviceCoreFormValues(device),
    coolantType: device.coolantType ?? '',
    ratedFlowRateLpm: device.ratedFlowRateLpm != null ? String(device.ratedFlowRateLpm) : '',
    ratedThermalCapacityKw: device.ratedThermalCapacityKw != null ? String(device.ratedThermalCapacityKw) : '',
    airflow: device.airflow,
    powerStatus: device.powerStatus ?? '',
  };
}

function CduEditForm({ device }: { device: Cdu }) {
  const { deviceId } = device;
  const edit = useRoleDeviceEdit(CDU_ROLE, device);
  const updateMutation = tsr.updateCdu.useMutation({ meta: { successMessage: 'CDU updated' } });
  const form = useForm<EditFormData>({ resolver: zodResolver(editSchema), defaultValues: formValues(device) });

  const onSubmit = async (formData: EditFormData) => {
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        ...deviceCoreUpdateBody(formData),
        coolantType: formData.coolantType.trim() || null,
        ratedFlowRateLpm: toNumber(formData.ratedFlowRateLpm),
        ratedThermalCapacityKw: toNumber(formData.ratedThermalCapacityKw),
        airflow: formData.airflow,
        powerStatus: formData.powerStatus === '' ? null : formData.powerStatus,
      },
    });
    await edit.saved();
  };

  return (
    <DeviceEditForm form={form} {...edit.formProps} pending={updateMutation.isPending} onSubmit={onSubmit}>
      <FormInput control={form.control} name="coolantType" label="Coolant" description="e.g. water, glycol." />
      <FormInput
        control={form.control}
        name="ratedFlowRateLpm"
        label="Flow rate (L/min)"
        description="Rated coolant flow at design conditions."
      />
      <FormInput
        control={form.control}
        name="ratedThermalCapacityKw"
        label="Thermal capacity (kW)"
        description="Rated heat-rejection capacity."
      />
      <FormSelect control={form.control} name="airflow" label="Airflow" options={AIRFLOW_OPTIONS} />
      <FormSelect control={form.control} name="powerStatus" label="Power status" options={POWER_OPTIONS} />
    </DeviceEditForm>
  );
}
