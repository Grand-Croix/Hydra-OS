import { zodResolver } from '@hookform/resolvers/zod';
import {
  OptionalAsnInputSchema,
  RoleDescriptorFormInputSchema,
  type Router,
  RouterPowerStatusSchema,
} from '@repo/api-client';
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
import { ROUTER_ROLE } from '~/components/devices/device-roles';
import { RoleDeviceEditPage, useRoleDeviceEdit } from '~/components/devices/role-device-edit';
import { tsr } from '~/lib/api';

const POWER_OPTIONS = powerStatusOptions(RouterPowerStatusSchema);

const editSchema = deviceCoreFormSchema.extend({
  routerType: RoleDescriptorFormInputSchema,
  bgpAsn: OptionalAsnInputSchema,
  powerStatus: z.union([z.literal(''), RouterPowerStatusSchema]),
});

type EditFormData = z.infer<typeof editSchema>;

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditRouterPage,
});

function EditRouterPage() {
  const { deviceId } = Route.useParams();
  return (
    <RoleDeviceEditPage config={ROUTER_ROLE} deviceId={deviceId}>
      {(device) => <RouterEditForm device={device} />}
    </RoleDeviceEditPage>
  );
}

function formValues(device: Router): EditFormData {
  return {
    ...deviceCoreFormValues(device),
    routerType: device.routerType ?? '',
    bgpAsn: device.bgpAsn != null ? String(device.bgpAsn) : '',
    powerStatus: device.powerStatus ?? '',
  };
}

function RouterEditForm({ device }: { device: Router }) {
  const { deviceId } = device;
  const edit = useRoleDeviceEdit(ROUTER_ROLE, device);
  const updateMutation = tsr.updateRouter.useMutation({ meta: { successMessage: 'Router updated' } });
  const form = useForm<EditFormData>({ resolver: zodResolver(editSchema), defaultValues: formValues(device) });

  const onSubmit = async (formData: EditFormData) => {
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        ...deviceCoreUpdateBody(formData),
        routerType: formData.routerType || null,
        bgpAsn: formData.bgpAsn === '' ? null : Number(formData.bgpAsn),
        powerStatus: formData.powerStatus === '' ? null : formData.powerStatus,
      },
    });
    await edit.saved();
  };

  return (
    <DeviceEditForm form={form} {...edit.formProps} pending={updateMutation.isPending} onSubmit={onSubmit}>
      <FormInput
        control={form.control}
        name="routerType"
        label="Router type"
        description="e.g. edge, core, border, internal."
      />
      <FormInput
        control={form.control}
        name="bgpAsn"
        label="BGP ASN"
        description="BGP autonomous system number this router announces from."
      />
      <FormSelect control={form.control} name="powerStatus" label="Power status" options={POWER_OPTIONS} />
    </DeviceEditForm>
  );
}
