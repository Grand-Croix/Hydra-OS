import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import {
  ProviderNetworkFormFields,
  providerNetworkFormSchema,
  providerNetworkFormValues,
  toProviderNetworkBody,
  type ProviderNetworkFormData,
} from '../-provider-network-form';

const networkRoute = getRouteApi('/_app/circuits/provider-networks/$networkId');

export const Route = createFileRoute('/_app/circuits/provider-networks/$networkId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditProviderNetworkPage,
});

function EditProviderNetworkPage() {
  const { networkId } = Route.useParams();
  const network = networkRoute.useLoaderData();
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
