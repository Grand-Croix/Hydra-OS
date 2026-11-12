import { createFileRoute } from '@tanstack/react-router';
import { SERVER_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceConsoleTab config={SERVER_TAB_SOURCE} deviceId={deviceId} />;
}
