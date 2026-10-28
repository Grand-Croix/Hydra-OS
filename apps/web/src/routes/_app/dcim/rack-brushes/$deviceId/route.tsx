import { isRecord } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceDetailLayout } from '~/components/devices/device-detail-layout';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Rack brush') },
  loader: ({ context: { queryClient }, params }) => RACK_BRUSH_ROLE.load(queryClient, params.deviceId),
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceDetailLayout config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
