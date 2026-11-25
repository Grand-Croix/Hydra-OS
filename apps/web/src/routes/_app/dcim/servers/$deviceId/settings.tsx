import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router';
import { DollarSign, Settings2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { IpxeBuildTargetSchema, LiveOsSlugSchema, type Server } from '@repo/api-client';
import { ipxeTargetOptions } from '@repo/domain-ui/enum-options';
import {
  deviceCoreFormSchema,
  deviceCoreFormValues,
  deviceCoreUpdateBody,
  DeviceEditForm,
  type DeviceCoreFormValues,
} from '@repo/domain-ui/form/device-core-form';
import { ServerPriceForm, type ServerPriceFormSubmitData } from '@repo/domain-ui/form/server-price-form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Label } from '@repo/ui/components/label';
import { Switch } from '@repo/ui/components/switch';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { AccessDeniedCard } from '~/components/access-denied-card';
import { DecommissionedServerOverlay } from '~/components/decommissioned-server-overlay';
import { DeviceModelField, DeviceZoneField } from '~/components/devices/device-core-pickers';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { BRAND_NAME } from '~/lib/branding';
import { DecommissionSection } from './-settings-decommission';

const parentRoute = getRouteApi('/_app/dcim/servers/$deviceId');

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/settings')({
  staticData: { breadcrumb: 'Settings' },
  component: ServerSettingsPage,
});

const serverInfoSchema = z.object({
  ipxeBuildTarget: z.union([z.literal(''), IpxeBuildTargetSchema]).optional(),
  liveOs: z.union([z.literal(''), LiveOsSlugSchema]).optional(),
});

type ServerInfoFormData = z.infer<typeof serverInfoSchema>;

const IPXE_TARGET_OPTIONS = ipxeTargetOptions('Inherit from prefix (default)');

function ServerSettingsPage() {
  const device = parentRoute.useLoaderData();
  const params = Route.useParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { can, isLoading } = usePermissions();

  useDocumentTitle('Settings');

  if (isLoading) return null;
  const canUpdate = can('device', 'update');
  const canDecommission = can('device', 'delete');
  if (!canUpdate && !canDecommission) {
    return <AccessDeniedCard message="You don't have permission to edit this server's settings." />;
  }

  return (
    <div className="relative space-y-4">
      <DecommissionedServerOverlay deletedAt={device.deletedAt} />
      {canUpdate && <DeviceDetailsCard device={device} />}
      {canUpdate && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ServerInfoCard device={device} deviceId={params.deviceId} queryClient={queryClient} router={router} />
          <MonetizationCard device={device} deviceId={params.deviceId} queryClient={queryClient} router={router} />
        </div>
      )}
      {canDecommission && <DecommissionSection device={device} />}
    </div>
  );
}

function DeviceDetailsCard({ device }: { device: Server }) {
  const deviceId = device.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const savedValues = () => deviceCoreFormValues({ ...device, nickname: device.dcim?.nickname, status: undefined });
  const form = useForm<DeviceCoreFormValues>({
    resolver: zodResolver(deviceCoreFormSchema),
    defaultValues: savedValues(),
  });
  const { mutateAsync: updateDeviceInfo, isPending } = tsr.updateServerInfo.useMutation({
    meta: { successMessage: 'Device updated' },
  });

  const onSubmit = async (values: DeviceCoreFormValues) => {
    await updateDeviceInfo({ params: { deviceId }, body: deviceCoreUpdateBody(values) });
    queryClient.removeQueries({ queryKey: ['server', deviceId] });
    await router.invalidate();
  };

  return (
    <DeviceEditForm
      form={form}
      title="Device"
      description="Name, serials, model and zone. The lifecycle drives the status, so it is not set here."
      role="Server"
      showStatus={false}
      modelField={<DeviceModelField seed={device.deviceModel} />}
      zoneField={<DeviceZoneField seed={device.zone} />}
      pending={isPending}
      onSubmit={onSubmit}
      onCancel={() => form.reset(savedValues())}
    />
  );
}

function ServerInfoCard({
  device,
  deviceId,
  queryClient,
  router,
}: {
  device: Server;
  deviceId: string;
  queryClient: ReturnType<typeof useQueryClient>;
  router: ReturnType<typeof useRouter>;
}) {
  const [ecoMode, setEcoMode] = useState(device.ecoMode);
  const [originalEcoMode] = useState(device.ecoMode);
  const ecoModeId = useId();

  const zoneLiveOs = tsr.getZoneLiveOs.useQuery({
    queryKey: ['zone', device.zoneId, 'live-os'],
    queryData: { params: { zoneId: device.zoneId ?? '' } },
    enabled: device.zoneId !== null,
  });
  const liveOsChoices = zoneLiveOs.data?.status === 200 ? zoneLiveOs.data.body : null;
  const liveOsOptions = (liveOsChoices?.options ?? []).map((option) => ({ label: option.name, value: option.slug }));
  const zoneDefaultSlug = liveOsChoices ? (liveOsChoices.liveOs ?? liveOsChoices.platformDefault) : null;
  const zoneDefaultName =
    liveOsChoices?.options.find((option) => option.slug === zoneDefaultSlug)?.name ?? zoneDefaultSlug;

  const form = useForm<ServerInfoFormData>({
    resolver: zodResolver(serverInfoSchema),
    defaultValues: {
      ipxeBuildTarget: device.ipxeBuildTarget ?? '',
      liveOs: device.liveOs ?? '',
    },
  });

  const { mutateAsync: updateDeviceInfo, isPending } = tsr.updateServerInfo.useMutation({
    meta: { successMessage: 'Settings updated' },
  });

  const currentIpxeTarget = form.watch('ipxeBuildTarget');
  const originalIpxeTarget = device.ipxeBuildTarget ?? '';
  const currentLiveOs = form.watch('liveOs');
  const hasChanges = useMemo(() => {
    return (
      ecoMode !== originalEcoMode || currentIpxeTarget !== originalIpxeTarget || currentLiveOs !== (device.liveOs ?? '')
    );
  }, [ecoMode, originalEcoMode, currentIpxeTarget, originalIpxeTarget, currentLiveOs, device.liveOs]);

  const handleSubmit = async (data: ServerInfoFormData) => {
    // '' (inherit) and undefined both map to null; any valid target passes through.
    const ipxeBuildTarget = data.ipxeBuildTarget || null;
    const ipxeChanged = (data.ipxeBuildTarget ?? '') !== originalIpxeTarget;
    const liveOsChanged = (data.liveOs ?? '') !== (device.liveOs ?? '');
    await updateDeviceInfo({
      params: { deviceId },
      body: {
        ecoMode,
        ...(ipxeChanged ? { ipxeBuildTarget } : {}),
        ...(liveOsChanged ? { liveOs: data.liveOs || null } : {}),
      },
    });

    queryClient.removeQueries({ queryKey: ['server', deviceId] });
    await router.invalidate();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings2 className="h-5 w-5" />
          Server Info
        </CardTitle>
        <CardDescription>Server information viewable only by members of your organization.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
          <div className="space-y-4">
            <FormSelect
              control={form.control}
              name="ipxeBuildTarget"
              label="iPXE boot target"
              options={IPXE_TARGET_OPTIONS}
              clearable
              placeholder="Inherit from prefix (default)"
              description="Per-device PXE boot firmware override. Inherit uses the prefix or system default."
            />
            <FormSelect
              control={form.control}
              name="liveOs"
              label="Live OS"
              options={liveOsOptions}
              clearable
              placeholder={zoneDefaultName ? `Zone default (${zoneDefaultName})` : 'Zone default'}
              description="Image this server boots for commissioning, discovery, provisioning, wipes and rescue."
            />
          </div>
          <div className="flex items-start gap-3">
            <Switch id={ecoModeId} checked={ecoMode} onCheckedChange={setEcoMode} />
            <div className="space-y-1">
              <Label htmlFor={ecoModeId}>Eco Mode</Label>
              <p className="text-muted-foreground text-sm">
                Machines with unrented status (Inventory) are automatically powered off to save energy.
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <FormSubmitButton pending={isPending} disabled={!hasChanges}>
              Save
            </FormSubmitButton>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function MonetizationCard({
  device,
  deviceId,
  queryClient,
  router,
}: {
  device: Server;
  deviceId: string;
  queryClient: ReturnType<typeof useQueryClient>;
  router: ReturnType<typeof useRouter>;
}) {
  const { mutateAsync: updateListing, isPending } = tsr.updateServerListing.useMutation({
    meta: { successMessage: 'Server monetization updated successfully' },
  });

  const handleSubmit = async (data: ServerPriceFormSubmitData) => {
    await updateListing({
      params: { deviceId },
      body: data,
    });

    queryClient.removeQueries({ queryKey: ['server', deviceId] });
    await router.invalidate();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <DollarSign className="h-5 w-5" />
          Monetization
        </CardTitle>
        <CardDescription>Modify the public listing of your device on {BRAND_NAME}.</CardDescription>
      </CardHeader>
      <CardContent>
        <ServerPriceForm devices={[device]} onSubmit={handleSubmit} isPending={isPending} />
      </CardContent>
    </Card>
  );
}
