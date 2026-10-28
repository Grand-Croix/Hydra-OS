import { createFileRoute } from '@tanstack/react-router';
import { SWITCH_ROLE } from '~/components/devices/device-roles';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceRackTab config={SWITCH_ROLE} deviceId={deviceId} />;
}
