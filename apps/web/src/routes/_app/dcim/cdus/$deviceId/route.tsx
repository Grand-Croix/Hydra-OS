import { isRecord } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceDetailLayout } from '~/components/devices/device-detail-layout';
import { CDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/cdus/$deviceId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'CDU') },
  loader: ({ context: { queryClient }, params }) => CDU_ROLE.load(queryClient, params.deviceId),
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceDetailLayout config={CDU_ROLE} deviceId={deviceId} />;
}
