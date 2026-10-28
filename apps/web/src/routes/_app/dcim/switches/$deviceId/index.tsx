import { createFileRoute } from '@tanstack/react-router';
import { DeviceOverview } from '~/components/devices/device-overview';
import { SWITCH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/')({
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceOverview config={SWITCH_ROLE} deviceId={deviceId} />;
}
