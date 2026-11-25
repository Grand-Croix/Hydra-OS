import { zodResolver } from '@hookform/resolvers/zod';
import type { PatchPanel } from '@repo/api-client';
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
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { RoleDeviceEditPage, useRoleDeviceEdit } from '~/components/devices/role-device-edit';
import { tsr } from '~/lib/api';

const wholeNumber = z.string().regex(/^\d*$/, 'Must be a whole number, or empty to clear');

const editSchema = deviceCoreFormSchema.extend({
  panelType: z.string(),
  portCount: wholeNumber,
  rackUnitHeight: wholeNumber,
});

type EditFormData = z.infer<typeof editSchema>;

const toNumber = (value: string) => (value.trim() === '' ? null : Number(value));

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditPatchPanelPage,
});

function EditPatchPanelPage() {
  const { deviceId } = Route.useParams();
  return (
    <RoleDeviceEditPage config={PATCH_PANEL_ROLE} deviceId={deviceId}>
      {(device) => <PatchPanelEditForm device={device} />}
    </RoleDeviceEditPage>
  );
}

function formValues(device: PatchPanel): EditFormData {
  return {
    ...deviceCoreFormValues(device),
    panelType: device.panelType ?? '',
    portCount: device.portCount != null ? String(device.portCount) : '',
    rackUnitHeight: device.rackUnitHeight != null ? String(device.rackUnitHeight) : '',
  };
}

function PatchPanelEditForm({ device }: { device: PatchPanel }) {
  const { deviceId } = device;
  const edit = useRoleDeviceEdit(PATCH_PANEL_ROLE, device);
  const updateMutation = tsr.updatePatchPanel.useMutation({ meta: { successMessage: 'Patch panel updated' } });
  const form = useForm<EditFormData>({ resolver: zodResolver(editSchema), defaultValues: formValues(device) });

  const onSubmit = async (formData: EditFormData) => {
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        ...deviceCoreUpdateBody(formData),
        panelType: formData.panelType.trim() || null,
        portCount: toNumber(formData.portCount),
        rackUnitHeight: toNumber(formData.rackUnitHeight),
      },
    });
    await edit.saved();
  };

  return (
    <DeviceEditForm form={form} {...edit.formProps} pending={updateMutation.isPending} onSubmit={onSubmit}>
      <FormInput
        control={form.control}
        name="panelType"
        label="Panel type"
        description="Medium the panel patches, such as fiber or copper."
      />
      <FormInput
        control={form.control}
        name="portCount"
        label="Port count"
        inputMode="numeric"
        description="Front-port positions the panel provides."
      />
      <FormInput
        control={form.control}
        name="rackUnitHeight"
        label="Height (U)"
        inputMode="numeric"
        description="Rack units the panel occupies."
      />
    </DeviceEditForm>
  );
}
