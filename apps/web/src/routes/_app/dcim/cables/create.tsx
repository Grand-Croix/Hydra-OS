import { zodResolver } from '@hookform/resolvers/zod';
import {
  DcimCableColorInputSchema,
  DcimCableLabelInputSchema,
  DcimCableLengthInputSchema,
  DcimCableLengthUnitSchema,
  DcimCableStatusSchema,
  DcimCableTerminationTypeSchema,
  DcimCableTypeSchema,
} from '@repo/api-client';
import { enumOptions } from '@repo/domain-ui/enum-options';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormColorPicker } from '@repo/ui/form/form-color-picker';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { CableTerminationPicker } from '~/components/cables/cable-termination-picker';
import { tsr } from '~/lib/api';

export const createSchema = z.object({
  type: DcimCableTypeSchema.or(z.literal('')),
  status: DcimCableStatusSchema.or(z.literal('')),
  label: DcimCableLabelInputSchema,
  color: DcimCableColorInputSchema,
  length: DcimCableLengthInputSchema,
  lengthUnit: DcimCableLengthUnitSchema.or(z.literal('')),
  description: z.string(),
  cableDetails: z.string(),
  aOwnerId: z.string().min(1, 'Select a device or circuit'),
  aType: DcimCableTerminationTypeSchema.or(z.literal('')),
  aPortId: z.string().min(1, 'Select a port'),
  bOwnerId: z.string().min(1, 'Select a device or circuit'),
  bType: DcimCableTerminationTypeSchema.or(z.literal('')),
  bPortId: z.string().min(1, 'Select a port'),
});

type CreateFormData = z.infer<typeof createSchema>;

// A port's Connection card links here with its own side prefilled.
const prefillSchema = z.object({
  aDeviceId: z.string().optional(),
  aCircuitId: z.string().optional(),
  aType: DcimCableTerminationTypeSchema.optional(),
  aPortId: z.string().optional(),
});

export const Route = createFileRoute('/_app/dcim/cables/create')({
  staticData: { breadcrumb: 'Create' },
  validateSearch: prefillSchema,
  component: CreateCablePage,
});

function CreateCablePage() {
  useDocumentTitle('Create Cable');
  const prefill = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: create, isPending } = tsr.createDcimCable.useMutation({
    meta: { successMessage: 'Cable created' },
  });

  const { control, handleSubmit, setValue } = useForm<CreateFormData>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      type: '',
      status: '',
      label: '',
      color: '',
      length: '',
      lengthUnit: '',
      description: '',
      cableDetails: '',
      aOwnerId: prefill.aDeviceId ?? prefill.aCircuitId ?? '',
      aType: prefill.aType ?? '',
      aPortId: prefill.aPortId ?? '',
      bOwnerId: '',
      bType: '',
      bPortId: '',
    },
  });

  const resetAPort = useCallback(() => setValue('aPortId', ''), [setValue]);
  const resetBPort = useCallback(() => setValue('bPortId', ''), [setValue]);
  const resetAOwner = useCallback(() => setValue('aOwnerId', ''), [setValue]);
  const resetBOwner = useCallback(() => setValue('bOwnerId', ''), [setValue]);

  const onSubmit = async (data: CreateFormData) => {
    if (!data.aType || !data.bType) return;
    await create({
      body: {
        type: data.type || undefined,
        status: data.status || undefined,
        label: data.label || undefined,
        color: data.color || undefined,
        length: data.length ? parseFloat(data.length) : undefined,
        lengthUnit: data.lengthUnit || undefined,
        description: data.description || undefined,
        cableDetails: data.cableDetails || undefined,
        aTermination: { type: data.aType, id: data.aPortId },
        bTermination: { type: data.bType, id: data.bPortId },
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['dcim-cables'] });
    navigate({ to: '/dcim/cables' });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Cable Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormInput control={control} name="label" label="Label" />
            <FormSelect
              control={control}
              name="type"
              label="Type"
              options={enumOptions(DcimCableTypeSchema, { COAX: 'Coax' })}
              placeholder="Select type"
            />
            <FormSelect
              control={control}
              name="status"
              label="Status"
              options={enumOptions(DcimCableStatusSchema)}
              placeholder="Select status"
            />
            <FormColorPicker control={control} name="color" label="Color" />
            <FormInput control={control} name="length" label="Length" />
            <FormSelect
              control={control}
              name="lengthUnit"
              label="Length Unit"
              options={enumOptions(DcimCableLengthUnitSchema, { FEET: 'Feet' })}
              placeholder="Select length unit"
            />
            <FormTextarea control={control} name="description" label="Description" />
            <FormTextarea
              control={control}
              name="cableDetails"
              label="Cable details"
              description="Part number, vendor or other notes about the cable itself."
            />
          </CardContent>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <CableTerminationPicker
            control={control}
            resetPort={resetAPort}
            resetOwner={resetAOwner}
            ownerName="aOwnerId"
            typeName="aType"
            portName="aPortId"
            title="A-side termination"
          />
          <CableTerminationPicker
            control={control}
            resetPort={resetBPort}
            resetOwner={resetBOwner}
            ownerName="bOwnerId"
            typeName="bType"
            portName="bPortId"
            title="B-side termination"
          />
        </div>

        <div className="flex gap-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Creating...' : 'Create Cable'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate({ to: '/dcim/cables' })}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
