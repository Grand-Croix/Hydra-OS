import { Skeleton } from '@repo/ui/components/skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { DecommissionedNotice } from './decommissioned-notice';
import { DeviceModelField, DeviceZoneField } from './device-core-pickers';
import { invalidateRoleDevice, type DeviceRoleConfig, type RoleDevice } from './device-roles';

/** Loads a role device for its edit page; a decommissioned one gets a notice instead of the form. */
export function RoleDeviceEditPage<D extends RoleDevice>({
  config,
  deviceId,
  children,
}: {
  config: DeviceRoleConfig<D>;
  deviceId: string;
  children: (device: D) => ReactNode;
}) {
  const { item, isPending } = config.useItem(deviceId);
  if (isPending) return <Skeleton className="h-64" />;
  if (!item) return null;
  if (item.deletedAt) return <DecommissionedNotice config={config} deviceId={deviceId} />;
  return children(item);
}

/** The `DeviceEditForm` props every role page shares, and the refresh and return after a save. */
export function useRoleDeviceEdit<D extends RoleDevice>(config: DeviceRoleConfig<D>, device: D) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toDetail = () => navigate(config.detail(device.deviceId));
  return {
    formProps: {
      title: `Edit ${config.label}`,
      description: `Update details for ${device.nickname || device.name}`,
      role: config.label,
      modelField: <DeviceModelField seed={device.deviceModel} />,
      zoneField: <DeviceZoneField seed={device.zone} />,
      onCancel: toDetail,
    },
    saved: async () => {
      await invalidateRoleDevice(config, queryClient, device.deviceId);
      await toDetail();
    },
  };
}
