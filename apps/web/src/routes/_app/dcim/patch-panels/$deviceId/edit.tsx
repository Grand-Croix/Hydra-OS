import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { invalidateRoleDevice, PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { tsr } from '~/lib/api';

const wholeNumber = z.string().regex(/^\d*$/, 'Must be a whole number, or empty to clear');

const editSchema = z.object({
  nickname: z.string(),
  description: z.string(),
  panelType: z.string(),
  portCount: wholeNumber,
  rackUnitHeight: wholeNumber,
});

type EditFormData = z.infer<typeof editSchema>;

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditPatchPanelPage,
});

function EditPatchPanelPage() {
  const { deviceId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { item: device, isPending: isLoading } = PATCH_PANEL_ROLE.useItem(deviceId);

  const updateMutation = tsr.updatePatchPanel.useMutation({ meta: { successMessage: 'Patch panel updated' } });

  const { control, handleSubmit, reset } = useForm<EditFormData>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      nickname: '',
      description: '',
      panelType: '',
      portCount: '',
      rackUnitHeight: '',
    },
  });

  useEffect(() => {
    if (device) {
      reset(
        {
          nickname: device.nickname ?? '',
          description: device.description ?? '',
          panelType: device.panelType ?? '',
          portCount: device.portCount != null ? String(device.portCount) : '',
          rackUnitHeight: device.rackUnitHeight != null ? String(device.rackUnitHeight) : '',
        },
        { keepDirtyValues: true },
      );
    }
  }, [device, reset]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!device) return null;

  if (device.deletedAt) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Patch Panel Decommissioned</CardTitle>
          <CardDescription>This patch panel has been decommissioned and can no longer be modified.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <Link to="/dcim/patch-panels/$deviceId" params={{ deviceId }}>
              Back to Patch Panel
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const onSubmit = async (formData: EditFormData) => {
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        nickname: formData.nickname.trim() || null,
        description: formData.description,
        panelType: formData.panelType.trim() || null,
        portCount: formData.portCount === '' ? null : Number(formData.portCount),
        rackUnitHeight: formData.rackUnitHeight === '' ? null : Number(formData.rackUnitHeight),
      },
    });
    await invalidateRoleDevice(PATCH_PANEL_ROLE, queryClient, deviceId);
    navigate({ to: '/dcim/patch-panels/$deviceId', params: { deviceId } });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Patch Panel</CardTitle>
        <CardDescription>Update details for {device.nickname || device.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormInput control={control} name="nickname" label="Nickname" />
          <FormTextarea
            control={control}
            name="description"
            label="Description"
            description="Operator notes: what it carries, quirks, who to call."
          />
          <FormInput
            control={control}
            name="panelType"
            label="Panel type"
            description="Medium the panel patches, such as fiber or copper."
          />
          <FormInput
            control={control}
            name="portCount"
            label="Port count"
            inputMode="numeric"
            description="Front-port positions the panel provides."
          />
          <FormInput
            control={control}
            name="rackUnitHeight"
            label="Height (U)"
            inputMode="numeric"
            description="Rack units the panel occupies."
          />
          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: '/dcim/patch-panels/$deviceId', params: { deviceId } })}
            >
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
