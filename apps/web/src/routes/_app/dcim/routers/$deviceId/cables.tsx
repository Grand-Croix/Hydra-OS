import { createFileRoute } from '@tanstack/react-router';
import { ROUTER_ROLE } from '~/components/devices/device-roles';
import { DeviceCablesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId/cables')({
  staticData: { breadcrumb: 'Cables' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceCablesTab config={ROUTER_ROLE} deviceId={deviceId} />;
}
