import { isRecord } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceDetailLayout } from '~/components/devices/device-detail-layout';
import { SWITCH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Switch') },
  loader: ({ context: { queryClient }, params }) => SWITCH_ROLE.load(queryClient, params.deviceId),
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceDetailLayout config={SWITCH_ROLE} deviceId={deviceId} />;
}
