import { createFileRoute } from '@tanstack/react-router';
import { SWITCH_ROLE } from '~/components/devices/device-roles';
import { DeviceInterfacesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/interfaces')({
  staticData: { breadcrumb: 'Interfaces' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceInterfacesTab config={SWITCH_ROLE} deviceId={deviceId} />;
}
