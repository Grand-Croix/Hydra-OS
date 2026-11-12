import { createFileRoute } from '@tanstack/react-router';
import { BRIDGE_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceChangelogTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: RouteComponent,
});

function RouteComponent() {
  const { bridgeId } = Route.useParams();
  return <DeviceChangelogTab config={BRIDGE_TAB_SOURCE} deviceId={bridgeId} />;
}
