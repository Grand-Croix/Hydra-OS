import { createFileRoute } from '@tanstack/react-router';
import { PDU_ROLE } from '~/components/devices/device-roles';
import { DeviceCablesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/cables')({
  staticData: { breadcrumb: 'Cables' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceCablesTab config={PDU_ROLE} deviceId={deviceId} />;
}
