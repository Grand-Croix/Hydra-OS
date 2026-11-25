import { createFileRoute } from '@tanstack/react-router';
import { ZCTRL_TAB_SOURCE } from '~/components/devices/device-tab-sources';
import { DeviceCablesTab } from '~/components/devices/device-tabs';

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/cables')({
  staticData: { breadcrumb: 'Cables' },
  component: RouteComponent,
});

function RouteComponent() {
  const { zctrlId } = Route.useParams();
  return <DeviceCablesTab config={ZCTRL_TAB_SOURCE} deviceId={zctrlId} />;
}
