import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { useZoneSearchQuery } from '~/components/fk-comboboxes';
import {
  VlanGroupFormFields,
  emptyVlanGroupForm,
  vlanGroupFormSchema,
  type VlanGroupFormData,
} from '~/components/vlan-groups/vlan-group-form';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/vlan-groups/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateVlanGroupPage,
});

export function CreateVlanGroupPage() {
  useDocumentTitle('Create VLAN Group');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutateAsync: createVlanGroup, isPending } = tsr.createVlanGroup.useMutation({
    meta: { successMessage: 'VLAN group created' },
  });

  // Same cache entry as the picker's unsearched options, so the gate reflects the fetch that fills it.
  const zonesQuery = useZoneSearchQuery('');
  const zonesFailed = zonesQuery.isError || (zonesQuery.data !== undefined && zonesQuery.data.status !== 200);

  const { control, handleSubmit } = useForm<VlanGroupFormData>({
    resolver: zodResolver(vlanGroupFormSchema),
    defaultValues: emptyVlanGroupForm,
  });

  const onSubmit = async (data: VlanGroupFormData) => {
    await createVlanGroup({ body: { ...data, description: data.description || null } });
    await queryClient.invalidateQueries({ queryKey: ['vlan-groups'] });
    navigate({ to: '/ipam/vlan-groups' });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle>Create VLAN group</CardTitle>
          <CardDescription>A VID range inside one zone; VLANs in the group take their VID from it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <VlanGroupFormFields
            control={control}
            zoneDisabled={zonesQuery.isPending || zonesFailed}
            zoneDescription={zonesFailed ? 'Could not load your zones. Refresh the page to try again.' : undefined}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => navigate({ to: '/ipam/vlan-groups' })}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create VLAN Group'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
