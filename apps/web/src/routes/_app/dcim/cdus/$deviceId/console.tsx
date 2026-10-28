import { createFileRoute } from '@tanstack/react-router';
import { CDU_ROLE } from '~/components/devices/device-roles';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/cdus/$deviceId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceConsoleTab config={CDU_ROLE} deviceId={deviceId} />;
}
