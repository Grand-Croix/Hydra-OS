import { zodResolver } from '@hookform/resolvers/zod';
import { DcimFeedLegPhaseSchema, DcimPowerOutletNameSchema, DcimPowerOutletTypeSchema } from '@repo/api-client';
import { FEED_LEG_PHASE_OPTIONS, POWER_OUTLET_TYPE_OPTIONS } from '@repo/domain-ui/components/power';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DeviceCombobox, PowerPortCombobox, usePowerPortOptions } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';

const createSchema = z.object({
  name: DcimPowerOutletNameSchema,
  type: DcimPowerOutletTypeSchema.or(z.literal('')),
  feedLegPhase: DcimFeedLegPhaseSchema.or(z.literal('')),
  description: z.string(),
  deviceId: z.string().min(1, 'Device ID is required'),
  powerPortId: z.string(),
});

type CreateFormData = z.infer<typeof createSchema>;

export const Route = createFileRoute('/_app/dcim/power-outlets/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreatePowerOutletPage,
});

function CreatePowerOutletPage() {
  useDocumentTitle('Create Power Outlet');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: create, isPending } = tsr.createDcimPowerOutlet.useMutation({
    meta: { successMessage: 'Power outlet created' },
  });

  const { control, handleSubmit, setValue } = useForm<CreateFormData>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      name: '',
      type: '',
      feedLegPhase: '',
      description: '',
      deviceId: '',
      powerPortId: '',
    },
  });

  const deviceId = useWatch({ control, name: 'deviceId' });
  const inlets = usePowerPortOptions(deviceId || undefined);
  const onlyInletId = inlets.length === 1 ? inlets[0].value : '';

  useEffect(() => {
    setValue('powerPortId', onlyInletId);
  }, [deviceId, onlyInletId, setValue]);

  const onSubmit = async (data: CreateFormData) => {
    await create({
      body: {
        name: data.name,
        type: data.type || undefined,
        feedLegPhase: data.feedLegPhase || undefined,
        description: data.description || undefined,
        deviceId: data.deviceId,
        powerPortId: data.powerPortId || undefined,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['dcim-power-outlets'] });
    navigate({ to: '/dcim/power-outlets' });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Power Outlet Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormInput control={control} name="name" label="Name" />
            <FormSelect
              control={control}
              name="type"
              label="Type"
              options={POWER_OUTLET_TYPE_OPTIONS}
              placeholder="Select type"
            />
            <FormSelect
              control={control}
              name="feedLegPhase"
              label="Feed Leg Phase"
              options={FEED_LEG_PHASE_OPTIONS}
              placeholder="Select feed leg phase"
            />
            <DeviceCombobox control={control} name="deviceId" />
            <PowerPortCombobox control={control} name="powerPortId" deviceId={deviceId || undefined} />
            <FormTextarea control={control} name="description" label="Description" />
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Creating...' : 'Create Power Outlet'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate({ to: '/dcim/power-outlets' })}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
