import { createFileRoute } from '@tanstack/react-router';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceConsoleTab config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
