import { createFileRoute } from '@tanstack/react-router';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';
import { DeviceMetadataTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/rack-brushes/$deviceId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceMetadataTab config={RACK_BRUSH_ROLE} deviceId={deviceId} />;
}
