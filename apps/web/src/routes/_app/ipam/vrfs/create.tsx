import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { VrfFormFields, emptyVrfForm, vrfFormSchema, type VrfFormData } from '~/components/vrfs/vrf-form';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/vrfs/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateVrfPage,
});

function CreateVrfPage() {
  useDocumentTitle('Create VRF');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutateAsync: createVrf, isPending } = tsr.createVrf.useMutation({
    meta: { successMessage: 'VRF created' },
  });

  const { control, handleSubmit } = useForm<VrfFormData>({
    resolver: zodResolver(vrfFormSchema),
    defaultValues: emptyVrfForm,
  });

  const onSubmit = async (data: VrfFormData) => {
    await createVrf({
      body: {
        name: data.name,
        rd: data.rd || undefined,
        description: data.description || undefined,
        zoneId: data.zoneId || null,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['vrfs'] });
    navigate({ to: '/ipam/vrfs' });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle>Create VRF</CardTitle>
          <CardDescription>A routing table whose prefixes and addresses may overlap other VRFs.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <VrfFormFields control={control} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => navigate({ to: '/ipam/vrfs' })}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create VRF'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
