import { createFileRoute } from '@tanstack/react-router';
import { SERVER_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceRackTab config={SERVER_TAB_SOURCE} deviceId={deviceId} />;
}
