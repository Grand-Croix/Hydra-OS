import { zodResolver } from '@hookform/resolvers/zod';
import { DcimRackNameSchema, DcimRackStatusSchema } from '@repo/api-client';
import { RACK_STATUS_OPTIONS } from '@repo/domain-ui/components/rack-views';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { RackRoleCombobox } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';

const editSchema = z.object({
  name: DcimRackNameSchema,
  facilityId: z.string().max(50),
  status: DcimRackStatusSchema,
  roleId: z.string(),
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

type EditFormData = z.infer<typeof editSchema>;

export const Route = createFileRoute('/_app/dcim/racks/$rackId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditRackPage,
});

function EditRackPage() {
  const { rackId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isPending: isLoading } = tsr.getDcimRack.useQuery({
    queryKey: ['dcim-rack', rackId],
    queryData: { params: { id: rackId } },
  });

  const updateMutation = tsr.updateDcimRack.useMutation({
    meta: { successMessage: 'Rack updated' },
  });

  const rack = data?.status === 200 ? data.body : null;

  const { control, handleSubmit, reset } = useForm<EditFormData>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      name: '',
      facilityId: '',
      status: 'ACTIVE',
      roleId: '',
      heightU: 42,
      startingUnit: 1,
      serial: '',
      assetTag: '',
      description: '',
    },
  });

  useEffect(() => {
    if (rack) {
      reset({
        name: rack.name,
        facilityId: rack.facilityId ?? '',
        status: rack.status,
        roleId: rack.roleId ?? '',
        heightU: rack.heightU,
        startingUnit: rack.startingUnit,
        serial: rack.serial ?? '',
        assetTag: rack.assetTag ?? '',
        description: rack.description ?? '',
      });
    }
  }, [rack, reset]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!rack) return null;

  const onSubmit = async (formData: EditFormData) => {
    await updateMutation.mutateAsync({
      params: { id: rackId },
      body: {
        ...formData,
        facilityId: formData.facilityId || null,
        roleId: formData.roleId || null,
        description: formData.description || null,
        serial: formData.serial || null,
        assetTag: formData.assetTag || null,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['dcim-racks'] });
    await queryClient.invalidateQueries({ queryKey: ['dcim-rack', rackId] });
    navigate({ to: '/dcim/racks/$rackId', params: { rackId } });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Pencil className="h-5 w-5" />
            Edit rack
          </CardTitle>
          <CardDescription>The zone is fixed; delete and recreate the rack to move it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormInput control={control} name="name" label="Name" />
            <FormInput
              control={control}
              name="facilityId"
              label="Facility ID"
              description="The number the DC floor uses for this rack."
            />
            <RackRoleCombobox
              control={control}
              name="roleId"
              seedOption={rack?.role ? { value: rack.role.id, label: rack.role.name } : undefined}
            />
            <FormSelect control={control} name="status" label="Status" options={RACK_STATUS_OPTIONS} />
            <FormNumberInput control={control} name="heightU" label="Height (U)" min={1} />
            <FormNumberInput control={control} name="startingUnit" label="Starting unit" min={1} />
            <FormInput control={control} name="serial" label="Serial" />
            <FormInput control={control} name="assetTag" label="Asset tag" />
          </div>
          <FormTextarea control={control} name="description" label="Description" />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: '/dcim/racks/$rackId', params: { rackId } })}
            >
              Cancel
            </Button>
            <FormSubmitButton pending={updateMutation.isPending}>Save Changes</FormSubmitButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
