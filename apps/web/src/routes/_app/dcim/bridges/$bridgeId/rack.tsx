import { createFileRoute } from '@tanstack/react-router';
import { BRIDGE_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { bridgeId } = Route.useParams();
  return <DeviceRackTab config={BRIDGE_TAB_SOURCE} deviceId={bridgeId} />;
}
