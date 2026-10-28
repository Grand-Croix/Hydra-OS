import { createFileRoute } from '@tanstack/react-router';
import { SWITCH_ROLE } from '~/components/devices/device-roles';
import { DeviceMetadataTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceMetadataTab config={SWITCH_ROLE} deviceId={deviceId} />;
}
