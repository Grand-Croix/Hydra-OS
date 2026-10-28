import { isRecord } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceDetailLayout } from '~/components/devices/device-detail-layout';
import { ROUTER_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/routers/$deviceId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Router') },
  loader: ({ context: { queryClient }, params }) => ROUTER_ROLE.load(queryClient, params.deviceId),
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceDetailLayout config={ROUTER_ROLE} deviceId={deviceId} />;
}
