import { createFileRoute } from '@tanstack/react-router';
import { PDU_ROLE } from '~/components/devices/device-roles';
import { DevicePowerTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/power')({
  staticData: { breadcrumb: 'Power' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DevicePowerTab config={PDU_ROLE} deviceId={deviceId} />;
}
