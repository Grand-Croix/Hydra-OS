import { createFileRoute } from '@tanstack/react-router';
import { ZCTRL_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceChangelogTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: RouteComponent,
});

function RouteComponent() {
  const { zctrlId } = Route.useParams();
  return <DeviceChangelogTab config={ZCTRL_TAB_SOURCE} deviceId={zctrlId} />;
}
