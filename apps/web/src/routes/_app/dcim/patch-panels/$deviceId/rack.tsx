import { createFileRoute } from '@tanstack/react-router';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/patch-panels/$deviceId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceRackTab config={PATCH_PANEL_ROLE} deviceId={deviceId} />;
}
