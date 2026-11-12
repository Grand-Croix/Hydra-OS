import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { IpAddressGatewayCard } from '~/components/ip-address-gateway-card';
import { useIpAddress } from '~/components/ip-addresses/use-ip-address';
import { tsr } from '~/lib/api';
import {
  ipAddressFormSchema,
  ipAddressFormValues,
  toUpdateIpAddressBody,
  type IpAddressFormData,
} from '../-ip-address-form';
import { IpAddressFormFields } from '../-ip-address-form-fields';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditIpAddressPage,
});

function EditIpAddressPage() {
  const { ipAddressId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { item: ipAddress, isPending: isLoading } = useIpAddress(ipAddressId);

  const updateMutation = tsr.updateIpAddress.useMutation({
    meta: { successMessage: 'IP address updated' },
  });

  const { control, handleSubmit, reset, setValue } = useForm<IpAddressFormData>({
    resolver: zodResolver(ipAddressFormSchema),
    defaultValues: ipAddressFormValues(),
  });

  useEffect(() => {
    if (ipAddress) reset(ipAddressFormValues(ipAddress));
  }, [ipAddress, reset]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!ipAddress) return null;

  const backToDetail = () => navigate({ to: '/ipam/ip-addresses/$ipAddressId', params: { ipAddressId } });

  const onSubmit = async (formData: IpAddressFormData) => {
    await updateMutation.mutateAsync({ params: { id: ipAddressId }, body: toUpdateIpAddressBody(formData) });
    await queryClient.invalidateQueries({ queryKey: ['ip-addresses'] });
    await queryClient.invalidateQueries({ queryKey: ['ip-address', ipAddressId] });
    backToDetail();
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit(onSubmit)}>
        <Card>
          <CardHeader>
            <CardTitle>Edit IP Address</CardTitle>
            <CardDescription>Update details for {ipAddress.address}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <IpAddressFormFields key={ipAddress.id} control={control} setValue={setValue} ipAddress={ipAddress} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={backToDetail}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>

      <IpAddressGatewayCard ipAddressId={ipAddressId} address={ipAddress.address} vrfId={ipAddress.vrfId} />
    </div>
  );
}
