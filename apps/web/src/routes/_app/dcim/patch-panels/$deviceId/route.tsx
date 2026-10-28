import { isRecord } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceDetailLayout } from '~/components/devices/device-detail-layout';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Patch panel') },
  loader: ({ context: { queryClient }, params }) => PATCH_PANEL_ROLE.load(queryClient, params.deviceId),
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceDetailLayout config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
