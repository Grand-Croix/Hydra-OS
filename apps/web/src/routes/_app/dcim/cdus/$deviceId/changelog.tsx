import { createFileRoute } from '@tanstack/react-router';
import { CDU_ROLE } from '~/components/devices/device-roles';
import { DeviceChangelogTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/cdus/$deviceId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceChangelogTab config={CDU_ROLE} deviceId={deviceId} />;
}
