import { createFileRoute } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { DeviceChangelogTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceChangelogTab config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
