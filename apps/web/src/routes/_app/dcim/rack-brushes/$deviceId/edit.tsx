import { zodResolver } from '@hookform/resolvers/zod';
import type { RackBrush } from '@repo/api-client';
import {
  deviceCoreFormSchema,
  deviceCoreFormValues,
  deviceCoreUpdateBody,
  DeviceEditForm,
} from '@repo/domain-ui/form/device-core-form';
import { FormInput } from '@repo/ui/form/form-input';
import { createFileRoute } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { RoleDeviceEditPage, useRoleDeviceEdit } from '~/components/devices/role-device-edit';
import { tsr } from '~/lib/api';

const wholeNumber = z.string().regex(/^\d*$/, 'Must be a whole number, or empty to clear');

const editSchema = deviceCoreFormSchema.extend({
  brushMaterial: z.string(),
  rackUnitHeight: wholeNumber,
});

type EditFormData = z.infer<typeof editSchema>;

const toNumber = (value: string) => (value.trim() === '' ? null : Number(value));

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditRackBrushPage,
});

function EditRackBrushPage() {
  const { deviceId } = Route.useParams();
  return (
    <RoleDeviceEditPage config={RACK_BRUSH_ROLE} deviceId={deviceId}>
      {(device) => <RackBrushEditForm device={device} />}
    </RoleDeviceEditPage>
  );
}

function formValues(device: RackBrush): EditFormData {
  return {
    ...deviceCoreFormValues(device),
    brushMaterial: device.brushMaterial ?? '',
    rackUnitHeight: device.rackUnitHeight != null ? String(device.rackUnitHeight) : '',
  };
}

function RackBrushEditForm({ device }: { device: RackBrush }) {
  const { deviceId } = device;
  const edit = useRoleDeviceEdit(RACK_BRUSH_ROLE, device);
  const updateMutation = tsr.updateRackBrush.useMutation({ meta: { successMessage: 'Rack brush updated' } });
  const form = useForm<EditFormData>({ resolver: zodResolver(editSchema), defaultValues: formValues(device) });

  const onSubmit = async (formData: EditFormData) => {
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        ...deviceCoreUpdateBody(formData),
        brushMaterial: formData.brushMaterial.trim() || null,
        rackUnitHeight: toNumber(formData.rackUnitHeight),
      },
    });
    await edit.saved();
  };

  return (
    <DeviceEditForm form={form} {...edit.formProps} pending={updateMutation.isPending} onSubmit={onSubmit}>
      <FormInput
        control={form.control}
        name="brushMaterial"
        label="Brush material"
        description="Bristle material, such as nylon or polypropylene."
      />
      <FormInput
        control={form.control}
        name="rackUnitHeight"
        label="Height (U)"
        inputMode="numeric"
        description="Rack units the brush panel occupies."
      />
    </DeviceEditForm>
  );
}
