import { createFileRoute } from '@tanstack/react-router';
import { SERVER_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceCablesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/cables')({
  staticData: { breadcrumb: 'Cables' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceCablesTab config={SERVER_TAB_SOURCE} deviceId={deviceId} />;
}
