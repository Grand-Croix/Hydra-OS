import { zodResolver } from '@hookform/resolvers/zod';
import {
  DcimInterfaceLinkTypeSchema,
  DcimInterfaceModeSchema,
  DcimInterfaceTypeSchema,
  INTERFACE_MTU_MAX,
  INTERFACE_MTU_MESSAGE,
  INTERFACE_MTU_MIN,
  INTERFACE_SPEED_MAX,
  macAddressSchema,
  type DcimInterface,
  type UpdateDcimInterfaceRequest,
} from '@repo/api-client';
import { enumOptions } from '@repo/domain-ui/enum-options';
import {
  INTERFACE_LINK_TYPE_OPTIONS,
  INTERFACE_MODE_OPTIONS,
  InterfaceDiscoveredFields,
  interfaceExtraFormSchema,
  interfaceExtraFormValues,
  interfaceExtraUpdateBody,
  InterfaceLinkFields,
  interfaceLinkOptions,
  type InterfaceExtraFormValues,
} from '@repo/domain-ui/form/interface-form';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormCheckbox } from '@repo/ui/form/form-checkbox';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import { FormProvider, useForm } from 'react-hook-form';
import { z } from 'zod';
import { interfacesQueryKey, parseIntOrNull } from '~/components/device-interfaces.utils';
import { tsr } from '~/lib/api';

const intInRange = (min: number, max: number) => (value: string) =>
  value === '' || (/^\d+$/.test(value) && Number(value) >= min && Number(value) <= max);

const editSchema = interfaceExtraFormSchema.extend({
  name: z.string().min(1, 'Name is required'),
  type: DcimInterfaceTypeSchema.or(z.literal('')),
  linkType: DcimInterfaceLinkTypeSchema.or(z.literal('')),
  mode: DcimInterfaceModeSchema.or(z.literal('')),
  enabled: z.boolean(),
  mgmtOnly: z.boolean(),
  markConnected: z.boolean(),
  mtu: z.string().refine(intInRange(INTERFACE_MTU_MIN, INTERFACE_MTU_MAX), INTERFACE_MTU_MESSAGE),
  macAddress: macAddressSchema,
  speed: z.string().refine(intInRange(1, INTERFACE_SPEED_MAX), 'Must be a positive whole number'),
  description: z.string(),
});

type EditFormData = z.infer<typeof editSchema>;
type BaseBody = Required<Pick<UpdateDcimInterfaceRequest, Exclude<keyof EditFormData, keyof InterfaceExtraFormValues>>>;

const TYPE_OPTIONS = enumOptions(DcimInterfaceTypeSchema, { BOND: 'Bond' });

export const Route = createFileRoute('/_app/dcim/interfaces/$interfaceId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditInterfacePage,
});

function EditInterfacePage() {
  const { interfaceId } = Route.useParams();
  const { data, isPending } = tsr.getDcimInterface.useQuery({
    queryKey: ['dcim-interface', interfaceId],
    queryData: { params: { id: interfaceId } },
  });

  if (isPending) return <Skeleton className="h-64" />;
  if (data?.status !== 200) return null;
  return <InterfaceEditForm iface={data.body} />;
}

function formValues(iface: DcimInterface): EditFormData {
  return {
    ...interfaceExtraFormValues(iface),
    name: iface.name,
    type: iface.type ?? '',
    linkType: iface.linkType ?? '',
    mode: iface.mode ?? '',
    enabled: iface.enabled,
    mgmtOnly: iface.mgmtOnly,
    markConnected: iface.markConnected,
    mtu: iface.mtu?.toString() ?? '',
    macAddress: iface.macAddress ?? '',
    speed: iface.speed?.toString() ?? '',
    description: iface.description ?? '',
  };
}

function InterfaceEditForm({ iface }: { iface: DcimInterface }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Untouched fields follow refetches so the changed-only discovery baseline matches what the form shows.
  const form = useForm<EditFormData>({
    resolver: zodResolver(editSchema),
    values: formValues(iface),
    resetOptions: { keepDirtyValues: true },
  });
  const updateMutation = tsr.updateDcimInterface.useMutation({ meta: { successMessage: 'Interface updated' } });
  const { data: siblings } = tsr.listDeviceInterfaces.useQuery({
    queryKey: interfacesQueryKey(iface.deviceId),
    queryData: { params: { deviceId: iface.deviceId } },
  });
  const links = interfaceLinkOptions(siblings?.status === 200 ? siblings.body : [], iface);

  const toDetail = () => navigate({ to: '/dcim/interfaces/$interfaceId', params: { interfaceId: iface.id } });

  const onSubmit = async (values: EditFormData) => {
    const base = {
      name: values.name,
      type: values.type || null,
      linkType: values.linkType || null,
      mode: values.mode || null,
      enabled: values.enabled,
      mgmtOnly: values.mgmtOnly,
      markConnected: values.markConnected,
      mtu: parseIntOrNull(values.mtu),
      macAddress: values.macAddress || null,
      speed: parseIntOrNull(values.speed),
      description: values.description.trim() || null,
    } satisfies BaseBody;
    await updateMutation.mutateAsync({
      params: { id: iface.id },
      body: { ...interfaceExtraUpdateBody(values, interfaceExtraFormValues(iface)), ...base },
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dcim-interfaces'] }),
      queryClient.invalidateQueries({ queryKey: interfacesQueryKey(iface.deviceId) }),
      queryClient.invalidateQueries({ queryKey: ['dcim-interface', iface.id] }),
    ]);
    toDetail();
  };

  const { control } = form;
  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Pencil className="h-5 w-5" />
              Edit interface
            </CardTitle>
            <CardDescription>Update details for {iface.name}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormInput control={control} name="name" label="Name" />
              <FormSelect
                control={control}
                name="type"
                label="Type"
                options={TYPE_OPTIONS}
                placeholder="None"
                clearable
              />
              <FormSelect
                control={control}
                name="linkType"
                label="Link type"
                options={INTERFACE_LINK_TYPE_OPTIONS}
                placeholder="None"
                clearable
              />
              <FormSelect
                control={control}
                name="mode"
                label="VLAN mode"
                options={INTERFACE_MODE_OPTIONS}
                placeholder="None"
                clearable
              />
              <FormInput control={control} name="mtu" label="MTU" inputMode="numeric" />
              <FormInput control={control} name="speed" label="Speed (Mbps)" inputMode="numeric" />
              <FormInput control={control} name="macAddress" label="MAC address" placeholder="00:11:22:33:44:55" />
              <InterfaceLinkFields {...links} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormCheckbox control={control} name="enabled" label="Enabled" />
              <FormCheckbox
                control={control}
                name="mgmtOnly"
                label="Management only"
                description="Carries out-of-band management traffic only."
              />
              <FormCheckbox
                control={control}
                name="markConnected"
                label="Mark connected"
                description="Treat as connected without a live link."
              />
            </div>
            <FormTextarea control={control} name="description" label="Description" />
            <InterfaceDiscoveredFields />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={toDetail}>
                Cancel
              </Button>
              <FormSubmitButton control={control} pending={updateMutation.isPending}>
                Save Changes
              </FormSubmitButton>
            </div>
          </CardContent>
        </Card>
      </form>
    </FormProvider>
  );
}
