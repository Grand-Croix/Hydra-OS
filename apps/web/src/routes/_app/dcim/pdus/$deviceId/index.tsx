import { createFileRoute } from '@tanstack/react-router';
import { DeviceOverview } from '~/components/devices/device-overview';
import { PDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/')({
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceOverview config={PDU_ROLE} deviceId={deviceId} />;
}
