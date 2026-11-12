import { createFileRoute } from '@tanstack/react-router';
import { BRIDGE_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { bridgeId } = Route.useParams();
  return <DeviceConsoleTab config={BRIDGE_TAB_SOURCE} deviceId={bridgeId} />;
}
