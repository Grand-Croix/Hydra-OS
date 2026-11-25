import { createFileRoute } from '@tanstack/react-router';
import { ZCTRL_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceRackTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/rack')({
  staticData: { breadcrumb: 'Rack' },
  component: RouteComponent,
});

function RouteComponent() {
  const { zctrlId } = Route.useParams();
  return <DeviceRackTab config={ZCTRL_TAB_SOURCE} deviceId={zctrlId} />;
}
