import { isRecord } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceDetailLayout } from '~/components/devices/device-detail-layout';
import { PDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'PDU') },
  loader: ({ context: { queryClient }, params }) => PDU_ROLE.load(queryClient, params.deviceId),
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceDetailLayout config={PDU_ROLE} deviceId={deviceId} />;
}
