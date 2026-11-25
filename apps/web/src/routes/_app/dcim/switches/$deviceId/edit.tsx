import { zodResolver } from '@hookform/resolvers/zod';
import { SWITCH_FABRICS, SWITCH_ROLES, SwitchPowerStatusSchema, type Switch } from '@repo/api-client';
import { SWITCH_FABRIC_OPTIONS, SWITCH_ROLE_OPTIONS } from '@repo/domain-ui/components/device-views';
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
import { SWITCH_ROLE } from '~/components/devices/device-roles';
import { RoleDeviceEditPage, useRoleDeviceEdit } from '~/components/devices/role-device-edit';
import { tsr } from '~/lib/api';

const wholeNumber = z.string().regex(/^\d*$/, 'Must be a whole number');

const editSchema = deviceCoreFormSchema.extend({
  switchRole: z.enum(['', ...SWITCH_ROLES]),
  fabric: z.enum(['', ...SWITCH_FABRICS]),
  portCount: wholeNumber,
  powerStatus: z.union([z.literal(''), SwitchPowerStatusSchema]),
});

type EditFormData = z.infer<typeof editSchema>;

const ROLE_OPTIONS = [{ label: 'Unspecified', value: '' }, ...SWITCH_ROLE_OPTIONS];
const FABRIC_OPTIONS = [{ label: 'Unspecified', value: '' }, ...SWITCH_FABRIC_OPTIONS];

const POWER_OPTIONS = powerStatusOptions(SwitchPowerStatusSchema);

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditSwitchPage,
});

function EditSwitchPage() {
  const { deviceId } = Route.useParams();
  return (
    <RoleDeviceEditPage config={SWITCH_ROLE} deviceId={deviceId}>
      {(device) => <SwitchEditForm device={device} />}
    </RoleDeviceEditPage>
  );
}

function formValues(sw: Switch): EditFormData {
  const role = editSchema.shape.switchRole.safeParse(sw.switchRole);
  const fabric = editSchema.shape.fabric.safeParse(sw.fabric);
  return {
    ...deviceCoreFormValues(sw),
    switchRole: role.success ? role.data : '',
    fabric: fabric.success ? fabric.data : '',
    portCount: sw.portCount != null ? String(sw.portCount) : '',
    powerStatus: sw.powerStatus ?? '',
  };
}

function SwitchEditForm({ device: sw }: { device: Switch }) {
  const deviceId = sw.deviceId;
  const edit = useRoleDeviceEdit(SWITCH_ROLE, sw);
  const updateMutation = tsr.updateSwitch.useMutation({ meta: { successMessage: 'Switch updated' } });
  const form = useForm<EditFormData>({ resolver: zodResolver(editSchema), defaultValues: formValues(sw) });

  const onSubmit = async (formData: EditFormData) => {
    const preserveLegacyRole =
      formData.switchRole === '' &&
      sw.switchRole != null &&
      !editSchema.shape.switchRole.safeParse(sw.switchRole).success;
    const preserveLegacyFabric =
      formData.fabric === '' && sw.fabric != null && !editSchema.shape.fabric.safeParse(sw.fabric).success;
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        ...deviceCoreUpdateBody(formData),
        ...(preserveLegacyRole ? {} : { switchRole: formData.switchRole === '' ? null : formData.switchRole }),
        ...(preserveLegacyFabric ? {} : { fabric: formData.fabric === '' ? null : formData.fabric }),
        portCount: formData.portCount.trim() === '' ? null : Number(formData.portCount),
        powerStatus: formData.powerStatus === '' ? null : formData.powerStatus,
      },
    });
    await edit.saved();
  };

  return (
    <DeviceEditForm form={form} {...edit.formProps} pending={updateMutation.isPending} onSubmit={onSubmit}>
      <FormSelect control={form.control} name="switchRole" label="Switch role" options={ROLE_OPTIONS} />
      <FormSelect control={form.control} name="fabric" label="Fabric" options={FABRIC_OPTIONS} />
      <FormInput
        control={form.control}
        name="portCount"
        label="Port count"
        description="Physical port count on the chassis."
      />
      <FormSelect control={form.control} name="powerStatus" label="Power status" options={POWER_OPTIONS} />
    </DeviceEditForm>
  );
}
