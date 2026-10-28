import { createFileRoute } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { DeviceCablesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/cables')({
  staticData: { breadcrumb: 'Cables' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceCablesTab config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
