import { createFileRoute } from '@tanstack/react-router';
import { ZCTRL_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DevicePowerTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/power')({
  staticData: { breadcrumb: 'Power' },
  component: RouteComponent,
});

function RouteComponent() {
  const { zctrlId } = Route.useParams();
  return <DevicePowerTab config={ZCTRL_TAB_SOURCE} deviceId={zctrlId} />;
}
