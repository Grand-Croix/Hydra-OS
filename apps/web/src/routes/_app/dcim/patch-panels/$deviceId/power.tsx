import { createFileRoute } from '@tanstack/react-router';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { DevicePowerTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/power')({
  staticData: { breadcrumb: 'Power' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DevicePowerTab config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
