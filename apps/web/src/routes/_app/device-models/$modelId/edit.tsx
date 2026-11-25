import { zodResolver } from '@hookform/resolvers/zod';
import { deviceModelLabel } from '@repo/domain-ui/components/device-views';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useNavigate, useRouter } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import {
  DeviceModelFields,
  deviceModelFormSchema,
  deviceModelFormValues,
  deviceModelRequestBody,
  type DeviceModelFormData,
} from '../-device-model-form';

export const Route = createFileRoute('/_app/device-models/$modelId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditDeviceModelPage,
});

const parentRoute = getRouteApi('/_app/device-models/$modelId');

function EditDeviceModelPage() {
  const model = parentRoute.useLoaderData();
  const router = useRouter();
  useDocumentTitle(model ? `Edit ${deviceModelLabel(model)}` : 'Edit device model');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: update, isPending } = tsr.updateDeviceModel.useMutation({
    meta: { successMessage: 'Device model updated' },
  });

  const { control, handleSubmit } = useForm<DeviceModelFormData>({
    resolver: zodResolver(deviceModelFormSchema),
    defaultValues: deviceModelFormValues(model ?? undefined),
  });

  if (!model) return null;

  const modelId = model.id;

  const backToModel = () => navigate({ to: '/device-models/$modelId', params: { modelId } });

  const onSubmit = async (data: DeviceModelFormData) => {
    await update({ params: { id: modelId }, body: deviceModelRequestBody(data) });
    await queryClient.invalidateQueries({ queryKey: ['device-models'] });
    await queryClient.invalidateQueries({ queryKey: ['device-model', modelId] });
    await router.invalidate();
    backToModel();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Pencil className="h-5 w-5" />
            Edit device model
          </CardTitle>
          <CardDescription>
            Changing the manufacturer or model also changes the slug zone controllers use as the device type.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <DeviceModelFields control={control} manufacturer={model.manufacturer} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={backToModel}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending}>Save Changes</FormSubmitButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
