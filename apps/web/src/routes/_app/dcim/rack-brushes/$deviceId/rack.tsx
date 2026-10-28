import { createFileRoute } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceRackTab config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
