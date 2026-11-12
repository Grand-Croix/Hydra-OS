import { createFileRoute } from '@tanstack/react-router';
import { SERVER_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DevicePowerTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/power')({
  staticData: { breadcrumb: 'Power' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DevicePowerTab config={SERVER_TAB_SOURCE} deviceId={deviceId} />;
}
