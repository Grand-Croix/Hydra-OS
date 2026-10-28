import { createFileRoute } from '@tanstack/react-router';
import { ROUTER_ROLE } from '~/components/devices/device-roles';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceConsoleTab config={ROUTER_ROLE} deviceId={deviceId} />;
}
