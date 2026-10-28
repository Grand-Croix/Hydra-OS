import { createFileRoute } from '@tanstack/react-router';
import { DeviceOverview } from '~/components/devices/device-overview';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/')({
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceOverview config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
