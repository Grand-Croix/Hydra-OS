import { createFileRoute } from '@tanstack/react-router';
import { RackDevicesCard } from '~/components/racks/rack-devices-card';

export const Route = createFileRoute('/_app/dcim/racks/$rackId/devices')({
  staticData: { breadcrumb: 'Devices' },
  component: RackDevices,
});

function RackDevices() {
  const { rackId } = Route.useParams();
  return <RackDevicesCard rackId={rackId} />;
}
