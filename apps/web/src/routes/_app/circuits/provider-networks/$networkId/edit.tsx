import { zodResolver } from '@hookform/resolvers/zod';
import type { ProviderNetwork } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';
import {
  ProviderNetworkFormFields,
  providerNetworkFormSchema,
  providerNetworkFormValues,
  toProviderNetworkBody,
  type ProviderNetworkFormData,
} from '../-provider-network-form';

export const Route = createFileRoute('/_app/circuits/provider-networks/$networkId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: () => (
    <OperatorOnly fallback={<Navigate to="/circuits/provider-networks" replace />}>
      <EditProviderNetworkPage />
    </OperatorOnly>
  ),
});

function EditProviderNetworkPage() {
  const { networkId } = Route.useParams();
  const { data } = tsr.getProviderNetwork.useQuery({
    queryKey: ['provider-network', networkId],
    queryData: { params: { id: networkId } },
  });
  if (data?.status !== 200) return null;
  return <EditProviderNetworkForm network={data.body} />;
}

function EditProviderNetworkForm({ network }: { network: ProviderNetwork }) {
  const networkId = network.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = tsr.updateProviderNetwork.useMutation({
    meta: { successMessage: 'Provider network updated' },
  });

  const { control, handleSubmit } = useForm<ProviderNetworkFormData>({
    resolver: zodResolver(providerNetworkFormSchema),
    defaultValues: providerNetworkFormValues(network),
  });

  const backToNetwork = () => navigate({ to: '/circuits/provider-networks/$networkId', params: { networkId } });

  const onSubmit = async (data: ProviderNetworkFormData) => {
    await mutateAsync({ params: { id: networkId }, body: toProviderNetworkBody(data) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['provider-networks'] }),
      queryClient.invalidateQueries({ queryKey: ['provider-network', networkId] }),
    ]);
    backToNetwork();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Provider Network</CardTitle>
        <CardDescription>Moving it to another provider keeps the circuits that end on it.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <ProviderNetworkFormFields control={control} network={network} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={backToNetwork}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
