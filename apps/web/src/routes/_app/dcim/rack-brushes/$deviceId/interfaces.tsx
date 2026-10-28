import { createFileRoute } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { DeviceInterfacesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/interfaces')({
  staticData: { breadcrumb: 'Interfaces' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceInterfacesTab config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
