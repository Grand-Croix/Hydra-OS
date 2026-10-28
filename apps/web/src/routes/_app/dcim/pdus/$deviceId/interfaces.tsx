import { createFileRoute } from '@tanstack/react-router';
import { PDU_ROLE } from '~/components/devices/device-roles';
import { DeviceInterfacesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/interfaces')({
  staticData: { breadcrumb: 'Interfaces' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceInterfacesTab config={PDU_ROLE} deviceId={deviceId} />;
}
