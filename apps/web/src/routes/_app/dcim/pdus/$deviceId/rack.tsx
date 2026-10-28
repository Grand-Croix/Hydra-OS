import { createFileRoute } from '@tanstack/react-router';
import { PDU_ROLE } from '~/components/devices/device-roles';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceRackTab config={PDU_ROLE} deviceId={deviceId} />;
}
