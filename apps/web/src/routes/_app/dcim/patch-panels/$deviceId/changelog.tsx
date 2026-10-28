import { createFileRoute } from '@tanstack/react-router';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { DeviceChangelogTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceChangelogTab config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
