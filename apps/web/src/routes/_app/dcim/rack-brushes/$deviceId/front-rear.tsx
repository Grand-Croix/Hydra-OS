import { createFileRoute } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { DeviceFrontRearTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/front-rear')({
  staticData: { breadcrumb: 'Front/Rear' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceFrontRearTab config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
