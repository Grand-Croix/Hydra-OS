import { zodResolver } from '@hookform/resolvers/zod';
import { SWITCH_FABRICS, SWITCH_ROLES } from '@repo/api-client';
import { SWITCH_FABRIC_OPTIONS, SWITCH_ROLE_OPTIONS } from '@repo/domain-ui/components/device-views';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { invalidateRoleDevice, SWITCH_ROLE } from '~/components/devices/device-roles';
import { tsr } from '~/lib/api';

const wholeNumber = z.string().regex(/^\d*$/, 'Must be a whole number');

const editSchema = z.object({
  nickname: z.string(),
  description: z.string(),
  switchRole: z.enum(['', ...SWITCH_ROLES]),
  fabric: z.enum(['', ...SWITCH_FABRICS]),
  portCount: wholeNumber,
  powerStatus: z.enum(['', 'On', 'Off']),
});

type EditFormData = z.infer<typeof editSchema>;

const ROLE_OPTIONS = [{ label: 'Unspecified', value: '' }, ...SWITCH_ROLE_OPTIONS];
const FABRIC_OPTIONS = [{ label: 'Unspecified', value: '' }, ...SWITCH_FABRIC_OPTIONS];

const POWER_OPTIONS = [
  { label: 'Unknown', value: '' },
  { label: 'On', value: 'On' },
  { label: 'Off', value: 'Off' },
] as const;

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditSwitchPage,
});

function EditSwitchPage() {
  const { deviceId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { item: sw, isPending: isLoading } = SWITCH_ROLE.useItem(deviceId);

  const updateMutation = tsr.updateSwitch.useMutation({ meta: { successMessage: 'Switch updated' } });

  const { control, handleSubmit, reset } = useForm<EditFormData>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      nickname: '',
      description: '',
      switchRole: '',
      fabric: '',
      portCount: '',
      powerStatus: '',
    },
  });

  useEffect(() => {
    if (sw) {
      const role = editSchema.shape.switchRole.safeParse(sw.switchRole);
      const fabric = editSchema.shape.fabric.safeParse(sw.fabric);
      reset(
        {
          nickname: sw.nickname ?? '',
          description: sw.description ?? '',
          switchRole: role.success ? role.data : '',
          fabric: fabric.success ? fabric.data : '',
          portCount: sw.portCount != null ? String(sw.portCount) : '',
          powerStatus: sw.powerStatus ?? '',
        },
        { keepDirtyValues: true },
      );
    }
  }, [sw, reset]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!sw) return null;

  if (sw.deletedAt) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Switch Decommissioned</CardTitle>
          <CardDescription>This switch has been decommissioned and can no longer be modified.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <Link to="/dcim/switches/$deviceId" params={{ deviceId }}>
              Back to Switch
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const onSubmit = async (formData: EditFormData) => {
    const preserveLegacyRole =
      formData.switchRole === '' &&
      sw.switchRole != null &&
      !editSchema.shape.switchRole.safeParse(sw.switchRole).success;
    const preserveLegacyFabric =
      formData.fabric === '' && sw.fabric != null && !editSchema.shape.fabric.safeParse(sw.fabric).success;
    await updateMutation.mutateAsync({
      params: { deviceId },
      body: {
        nickname: formData.nickname.trim() || null,
        description: formData.description,
        ...(preserveLegacyRole ? {} : { switchRole: formData.switchRole === '' ? null : formData.switchRole }),
        ...(preserveLegacyFabric ? {} : { fabric: formData.fabric === '' ? null : formData.fabric }),
        portCount: formData.portCount.trim() === '' ? null : Number(formData.portCount),
        powerStatus: formData.powerStatus === '' ? null : formData.powerStatus,
      },
    });
    await invalidateRoleDevice(SWITCH_ROLE, queryClient, deviceId);
    navigate({ to: '/dcim/switches/$deviceId', params: { deviceId } });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Switch</CardTitle>
        <CardDescription>Update details for {sw.nickname || sw.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormInput control={control} name="nickname" label="Nickname" />
          <FormTextarea
            control={control}
            name="description"
            label="Description"
            description="Operator notes: what it feeds, quirks, who to call."
          />
          <FormSelect control={control} name="switchRole" label="Role" options={ROLE_OPTIONS} />
          <FormSelect control={control} name="fabric" label="Fabric" options={FABRIC_OPTIONS} />
          <FormInput
            control={control}
            name="portCount"
            label="Port count"
            description="Physical port count on the chassis."
          />
          <FormSelect control={control} name="powerStatus" label="Power status" options={POWER_OPTIONS} />
          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: '/dcim/switches/$deviceId', params: { deviceId } })}
            >
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
