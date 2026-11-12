import { createFileRoute } from '@tanstack/react-router';
import { BRIDGE_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceFrontRearTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId/front-rear')({
  staticData: { breadcrumb: 'Front/Rear' },
  component: RouteComponent,
});

function RouteComponent() {
  const { bridgeId } = Route.useParams();
  return <DeviceFrontRearTab config={BRIDGE_TAB_SOURCE} deviceId={bridgeId} />;
}
