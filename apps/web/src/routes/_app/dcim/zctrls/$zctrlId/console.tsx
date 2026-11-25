import { createFileRoute } from '@tanstack/react-router';
import { ZCTRL_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceConsoleTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/console')({
  staticData: { breadcrumb: 'Console' },
  component: RouteComponent,
});

function RouteComponent() {
  const { zctrlId } = Route.useParams();
  return <DeviceConsoleTab config={ZCTRL_TAB_SOURCE} deviceId={zctrlId} />;
}
