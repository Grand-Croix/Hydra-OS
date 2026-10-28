import { createFileRoute } from '@tanstack/react-router';
import { DeviceOverview } from '~/components/devices/device-overview';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/')({
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceOverview config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
