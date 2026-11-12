import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';
import {
  ProviderNetworkFormFields,
  providerNetworkFormSchema,
  providerNetworkFormValues,
  type ProviderNetworkFormData,
} from './-provider-network-form';

export const Route = createFileRoute('/_app/circuits/provider-networks/create')({
  staticData: { breadcrumb: 'Create' },
  component: () => (
    <OperatorOnly fallback={<Navigate to="/circuits/provider-networks" replace />}>
      <CreateProviderNetworkPage />
    </OperatorOnly>
  ),
});

function CreateProviderNetworkPage() {
  useDocumentTitle('Create Provider Network');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = tsr.createProviderNetwork.useMutation({
    meta: { successMessage: 'Provider network created' },
  });

  const { control, handleSubmit } = useForm<ProviderNetworkFormData>({
    resolver: zodResolver(providerNetworkFormSchema),
    defaultValues: providerNetworkFormValues(),
  });

  const onSubmit = async (data: ProviderNetworkFormData) => {
    const response = await mutateAsync({
      body: {
        name: data.name,
        providerId: data.providerId,
        description: data.description || undefined,
        comments: data.comments || undefined,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ['provider-networks'] });
    navigate({ to: '/circuits/provider-networks/$networkId', params: { networkId: response.body.id } });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create Provider Network</CardTitle>
        <CardDescription>A network a provider operates, such as an exchange or an MPLS backbone.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <ProviderNetworkFormFields control={control} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => navigate({ to: '/circuits/provider-networks' })}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create Provider Network'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
