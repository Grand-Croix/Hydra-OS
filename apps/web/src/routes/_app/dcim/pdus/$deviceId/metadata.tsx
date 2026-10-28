import { createFileRoute } from '@tanstack/react-router';
import { PDU_ROLE } from '~/components/devices/device-roles';
import { DeviceMetadataTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceMetadataTab config={PDU_ROLE} deviceId={deviceId} />;
}
