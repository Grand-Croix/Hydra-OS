import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { invalidateVlanGroup, useVlanGroup } from '~/components/vlan-groups/use-vlan-group';
import {
  VlanGroupFormFields,
  emptyVlanGroupForm,
  vlanGroupFormSchema,
  vlanGroupFormValues,
  type VlanGroupFormData,
} from '~/components/vlan-groups/vlan-group-form';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/vlan-groups/$vlanGroupId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditVlanGroupPage,
});

function EditVlanGroupPage() {
  const { vlanGroupId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { item: vlanGroup, isPending: isLoading } = useVlanGroup(vlanGroupId);

  const updateMutation = tsr.updateVlanGroup.useMutation({
    meta: { successMessage: 'VLAN group updated' },
  });

  const { control, handleSubmit, reset } = useForm<VlanGroupFormData>({
    resolver: zodResolver(vlanGroupFormSchema),
    defaultValues: emptyVlanGroupForm,
  });

  useEffect(() => {
    if (vlanGroup) reset(vlanGroupFormValues(vlanGroup));
  }, [vlanGroup, reset]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!vlanGroup) return null;

  const onSubmit = async (formData: VlanGroupFormData) => {
    await updateMutation.mutateAsync({
      params: { id: vlanGroupId },
      body: { ...formData, description: formData.description || null },
    });
    await queryClient.invalidateQueries({ queryKey: ['vlan-groups'] });
    await invalidateVlanGroup(queryClient, vlanGroupId);
    navigate({ to: '/ipam/vlan-groups/$vlanGroupId', params: { vlanGroupId } });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle>Edit VLAN group</CardTitle>
          <CardDescription>Update details for {vlanGroup.name}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <VlanGroupFormFields control={control} group={vlanGroup} />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: '/ipam/vlan-groups/$vlanGroupId', params: { vlanGroupId } })}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
