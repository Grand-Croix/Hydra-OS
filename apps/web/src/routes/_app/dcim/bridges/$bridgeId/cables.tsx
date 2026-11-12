import { createFileRoute } from '@tanstack/react-router';
import { BRIDGE_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceCablesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId/cables')({
  staticData: { breadcrumb: 'Cables' },
  component: RouteComponent,
});

function RouteComponent() {
  const { bridgeId } = Route.useParams();
  return <DeviceCablesTab config={BRIDGE_TAB_SOURCE} deviceId={bridgeId} />;
}
