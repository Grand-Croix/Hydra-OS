import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { tsr } from '~/lib/api';
import {
  ipAddressFormSchema,
  ipAddressFormValues,
  toCreateIpAddressBody,
  type IpAddressFormData,
} from './-ip-address-form';
import { IpAddressFormFields } from './-ip-address-form-fields';

const searchSchema = z.object({
  vrfId: z.string().uuid().optional(),
  prefixId: z.string().uuid().optional(),
});

export const Route = createFileRoute('/_app/ipam/ip-addresses/create')({
  staticData: { breadcrumb: 'Create' },
  validateSearch: searchSchema,
  component: CreateIpAddressPage,
});

function CreateIpAddressPage() {
  useDocumentTitle('Create IP Address');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { vrfId, prefixId } = Route.useSearch();
  const { mutateAsync: createIpAddress, isPending } = tsr.createIpAddress.useMutation({
    meta: { successMessage: 'IP address created' },
  });

  const { control, handleSubmit, setValue } = useForm<IpAddressFormData>({
    resolver: zodResolver(ipAddressFormSchema),
    defaultValues: ipAddressFormValues(undefined, vrfId),
  });

  const onSubmit = async (data: IpAddressFormData) => {
    const response = await createIpAddress({ body: toCreateIpAddressBody(data) });
    await queryClient.invalidateQueries({ queryKey: ['ip-addresses'] });
    if (prefixId) await queryClient.invalidateQueries({ queryKey: ['prefix', prefixId] });
    if (response.status === 201) {
      navigate({ to: '/ipam/ip-addresses/$ipAddressId', params: { ipAddressId: response.body.id } });
    }
  };

  const cancel = () =>
    prefixId
      ? navigate({ to: '/ipam/prefixes/$prefixId/ip-addresses', params: { prefixId } })
      : navigate({ to: '/ipam/ip-addresses' });

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardHeader>
          <CardTitle>IP Address Details</CardTitle>
          <CardDescription>The address, its VRF, and the device interface it is assigned to.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <IpAddressFormFields control={control} setValue={setValue} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create IP Address'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
