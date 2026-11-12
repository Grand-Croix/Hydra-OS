import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { entityIcon } from '~/components/entity-chip';
import { tsr } from '~/lib/api';
import {
  DeviceModelFields,
  deviceModelFormSchema,
  deviceModelFormValues,
  deviceModelRequestBody,
  type DeviceModelFormData,
} from './-device-model-form';

const DeviceModelIcon = entityIcon('deviceModel');

export const Route = createFileRoute('/_app/device-models/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateDeviceModelPage,
});

function CreateDeviceModelPage() {
  useDocumentTitle('Create Device Model');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: create, isPending } = tsr.createDeviceModel.useMutation({
    meta: { successMessage: 'Device model created' },
  });

  const { control, handleSubmit } = useForm<DeviceModelFormData>({
    resolver: zodResolver(deviceModelFormSchema),
    defaultValues: deviceModelFormValues(),
  });

  const onSubmit = async (data: DeviceModelFormData) => {
    const response = await create({ body: deviceModelRequestBody(data) });
    await queryClient.invalidateQueries({ queryKey: ['device-models'] });
    if (response.status === 201) navigate({ to: '/device-models/$modelId', params: { modelId: response.body.id } });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Create Device Model" description="Describe a hardware model so devices can reference it." />
      <form onSubmit={handleSubmit(onSubmit)}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DeviceModelIcon className="h-5 w-5" />
              Device model
            </CardTitle>
            <CardDescription>
              Who makes it, what it is called and how much rack space and power it takes.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <DeviceModelFields control={control} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => navigate({ to: '/device-models' })}>
                Cancel
              </Button>
              <FormSubmitButton pending={isPending}>Create Device Model</FormSubmitButton>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
