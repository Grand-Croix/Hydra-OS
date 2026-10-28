import { createFileRoute } from '@tanstack/react-router';
import { ROUTER_ROLE } from '~/components/devices/device-roles';
import { DeviceFrontRearTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/front-rear')({
  staticData: { breadcrumb: 'Front/Rear' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceFrontRearTab config={ROUTER_ROLE} deviceId={deviceId} />;
}
