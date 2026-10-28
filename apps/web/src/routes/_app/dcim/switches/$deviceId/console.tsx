import { createFileRoute } from '@tanstack/react-router';
import { SWITCH_ROLE } from '~/components/devices/device-roles';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceConsoleTab config={SWITCH_ROLE} deviceId={deviceId} />;
}
