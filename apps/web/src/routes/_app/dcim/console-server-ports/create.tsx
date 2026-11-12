import { zodResolver } from '@hookform/resolvers/zod';
import { DcimConsolePortTypeSchema, DcimConsoleServerPortNameSchema } from '@repo/api-client';
import { CONSOLE_PORT_TYPE_OPTIONS } from '@repo/domain-ui/components/port-types';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DeviceCombobox } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';

const createSchema = z.object({
  name: DcimConsoleServerPortNameSchema,
  type: DcimConsolePortTypeSchema.or(z.literal('')),
  speed: z.string(),
  description: z.string(),
  deviceId: z.string().min(1, 'Device ID is required'),
});

type CreateFormData = z.infer<typeof createSchema>;

export const Route = createFileRoute('/_app/dcim/console-server-ports/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateConsoleServerPortPage,
});

function CreateConsoleServerPortPage() {
  useDocumentTitle('Create Console Server Port');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: create, isPending } = tsr.createDcimConsoleServerPort.useMutation({
    meta: { successMessage: 'Console server port created' },
  });

  const { control, handleSubmit } = useForm<CreateFormData>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      name: '',
      type: '',
      speed: '',
      description: '',
      deviceId: '',
    },
  });

  const onSubmit = async (data: CreateFormData) => {
    await create({
      body: {
        name: data.name,
        type: data.type || undefined,
        speed: data.speed ? parseInt(data.speed, 10) : undefined,
        description: data.description || undefined,
        deviceId: data.deviceId,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['dcim-console-server-ports'] });
    navigate({ to: '/dcim/console-server-ports' });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Console Server Port Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormInput control={control} name="name" label="Name" />
            <FormSelect
              control={control}
              name="type"
              label="Type"
              options={CONSOLE_PORT_TYPE_OPTIONS}
              placeholder="Select type"
            />
            <FormInput control={control} name="speed" label="Speed" />
            <DeviceCombobox control={control} name="deviceId" />
            <FormTextarea control={control} name="description" label="Description" />
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Creating...' : 'Create Console Server Port'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate({ to: '/dcim/console-server-ports' })}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
