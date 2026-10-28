import { createFileRoute } from '@tanstack/react-router';
import { ROUTER_ROLE } from '~/components/devices/device-roles';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceRackTab config={ROUTER_ROLE} deviceId={deviceId} />;
}
