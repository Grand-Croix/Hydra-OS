import { createFileRoute } from '@tanstack/react-router';
import { DeviceOverview } from '~/components/devices/device-overview';
import { CDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/cdus/$deviceId/')({
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceOverview config={CDU_ROLE} deviceId={deviceId} />;
}
