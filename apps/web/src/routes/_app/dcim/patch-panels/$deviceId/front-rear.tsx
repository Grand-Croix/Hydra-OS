import { createFileRoute } from '@tanstack/react-router';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { DeviceFrontRearTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/front-rear')({
  staticData: { breadcrumb: 'Front/Rear' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceFrontRearTab config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
