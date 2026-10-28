import { createFileRoute } from '@tanstack/react-router';
import { DeviceOverview } from '~/components/devices/device-overview';
import { ROUTER_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/')({
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceOverview config={ROUTER_ROLE} deviceId={deviceId} />;
}
