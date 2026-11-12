import { createFileRoute } from '@tanstack/react-router';
import { SERVER_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceFrontRearTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/front-rear')({
  staticData: { breadcrumb: 'Front/Rear' },
  component: RouteComponent,
});

function RouteComponent() {
  const { deviceId } = Route.useParams();
  return <DeviceFrontRearTab config={SERVER_TAB_SOURCE} deviceId={deviceId} />;
}
