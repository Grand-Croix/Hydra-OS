import { zodResolver } from '@hookform/resolvers/zod';
import {
  deviceCoreFormSchema,
  deviceCoreFormValues,
  deviceCoreUpdateBody,
  DeviceEditForm,
  ZCTRL_NAME_READ_ONLY,
  type DeviceCoreFormValues,
} from '@repo/domain-ui/form/device-core-form';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useNavigate, useRouter } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { DeviceModelField } from '~/components/devices/device-core-pickers';
import { zctrlQueryKey } from '~/components/devices/device-tab-sources';
import { tsr } from '~/lib/api';

const parentRoute = getRouteApi('/_app/dcim/zctrls/$zctrlId');

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditZctrlPage,
});

function EditZctrlPage() {
  const zctrl = parentRoute.useLoaderData();
  const { zctrlId } = Route.useParams();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const updateMutation = tsr.updateZctrl.useMutation({ meta: { successMessage: 'Zone controller updated' } });
  const form = useForm<DeviceCoreFormValues>({
    resolver: zodResolver(deviceCoreFormSchema),
    defaultValues: deviceCoreFormValues(zctrl),
  });

  const toDetail = () => navigate({ to: '/dcim/zctrls/$zctrlId', params: { zctrlId } });

  const onSubmit = async (values: DeviceCoreFormValues) => {
    await updateMutation.mutateAsync({ params: { zctrlId }, body: deviceCoreUpdateBody(values) });
    await queryClient.invalidateQueries({ queryKey: zctrlQueryKey(zctrlId) });
    await router.invalidate();
    toDetail();
  };

  return (
    <DeviceEditForm
      form={form}
      title="Edit zone controller"
      description={`Update details for ${zctrl.name}. A zone controller's name and zone are fixed.`}
      role="Bridge"
      nameReadOnly={ZCTRL_NAME_READ_ONLY}
      modelField={<DeviceModelField seed={zctrl.deviceModel} />}
      pending={updateMutation.isPending}
      onSubmit={onSubmit}
      onCancel={toDetail}
    />
  );
}
