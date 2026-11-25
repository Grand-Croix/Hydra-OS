import { zodResolver } from '@hookform/resolvers/zod';
import { DcimRackNameSchema, DcimRackStatusSchema } from '@repo/api-client';
import { RACK_STATUS_OPTIONS } from '@repo/domain-ui/components/rack-views';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { entityIcon } from '~/components/entity-chip';
import { RackRoleCombobox, ZoneCombobox } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';

const createSchema = z.object({
  name: DcimRackNameSchema,
  facilityId: z.string().max(50),
  status: DcimRackStatusSchema,
  roleId: z.string(),
  zoneId: z.string().uuid('Zone ID is required'),
  heightU: z.coerce.number().int().min(1, 'Height must be at least 1').max(1000, 'Height must be at most 1000'),
  startingUnit: z.coerce
    .number()
    .int()
    .min(1, 'Starting unit must be at least 1')
    .max(1000, 'Starting unit must be at most 1000'),
  serial: z.string(),
  assetTag: z.string(),
  description: z.string(),
});

type CreateFormData = z.infer<typeof createSchema>;

const RackIcon = entityIcon('rack');

export const Route = createFileRoute('/_app/dcim/racks/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateRackPage,
});

function CreateRackPage() {
  useDocumentTitle('Create Rack');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: create, isPending } = tsr.createDcimRack.useMutation({
    meta: { successMessage: 'Rack created' },
  });

  const { control, handleSubmit } = useForm<CreateFormData>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      name: '',
      facilityId: '',
      status: 'ACTIVE',
      roleId: '',
      zoneId: '',
      heightU: 42,
      startingUnit: 1,
      serial: '',
      assetTag: '',
      description: '',
    },
  });

  const onSubmit = async (data: CreateFormData) => {
    await create({
      body: {
        name: data.name,
        facilityId: data.facilityId || undefined,
        status: data.status,
        roleId: data.roleId || undefined,
        zoneId: data.zoneId,
        heightU: data.heightU,
        startingUnit: data.startingUnit,
        description: data.description || undefined,
        serial: data.serial || undefined,
        assetTag: data.assetTag || undefined,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['dcim-racks'] });
    navigate({ to: '/dcim/racks' });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Create Rack" description="Add a rack to a zone; devices are racked in it from its page." />
      <form onSubmit={handleSubmit(onSubmit)}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <RackIcon className="h-5 w-5" />
              Rack
            </CardTitle>
            <CardDescription>Where the rack stands, how its units are numbered and how to identify it.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <ZoneCombobox control={control} name="zoneId" />
              </div>
              <FormInput control={control} name="name" label="Name" />
              <FormInput
                control={control}
                name="facilityId"
                label="Facility ID"
                description="The number the DC floor uses for this rack."
              />
              <RackRoleCombobox control={control} name="roleId" />
              <FormSelect control={control} name="status" label="Status" options={RACK_STATUS_OPTIONS} />
              <FormNumberInput control={control} name="heightU" label="Height (U)" min={1} />
              <FormNumberInput control={control} name="startingUnit" label="Starting unit" min={1} />
              <FormInput control={control} name="serial" label="Serial" />
              <FormInput control={control} name="assetTag" label="Asset tag" />
            </div>
            <FormTextarea control={control} name="description" label="Description" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => navigate({ to: '/dcim/racks' })}>
                Cancel
              </Button>
              <FormSubmitButton pending={isPending}>Create Rack</FormSubmitButton>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
