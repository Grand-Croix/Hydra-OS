import { createFileRoute } from '@tanstack/react-router';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { DeviceInterfacesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/interfaces')({
  staticData: { breadcrumb: 'Interfaces' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceInterfacesTab config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
