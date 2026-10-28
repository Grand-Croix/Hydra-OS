import { createFileRoute } from '@tanstack/react-router';
import { ROUTER_ROLE } from '~/components/devices/device-roles';
import { DevicePowerTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/power')({
  staticData: { breadcrumb: 'Power' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DevicePowerTab config={ROUTER_ROLE} deviceId={deviceId} />;
}
