import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import {
  VlanFormFields,
  emptyVlanForm,
  vlanFormSchema,
  vlanRequestBody,
  type VlanFormData,
} from '~/components/vlans/vlan-form';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/vlans/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateVlanPage,
});

function CreateVlanPage() {
  useDocumentTitle('Create VLAN');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutateAsync: createVlan, isPending } = tsr.createVlan.useMutation({
    meta: { successMessage: 'VLAN created' },
  });

  const { control, handleSubmit } = useForm<VlanFormData>({
    resolver: zodResolver(vlanFormSchema),
    defaultValues: emptyVlanForm,
  });

  const onSubmit = async (data: VlanFormData) => {
    await createVlan({
      body: { ...vlanRequestBody(data), description: data.description || undefined },
    });
    await queryClient.invalidateQueries({ queryKey: ['vlans'] });
    navigate({ to: '/ipam/vlans' });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle>Create VLAN</CardTitle>
          <CardDescription>A layer-2 segment, optionally scoped to a zone, VLAN group and VRF.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <VlanFormFields control={control} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => navigate({ to: '/ipam/vlans' })}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create VLAN'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
