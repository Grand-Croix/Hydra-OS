import { createFileRoute } from '@tanstack/react-router';
import { DeviceListLayout } from '~/components/devices/device-list-layout';
import { SWITCH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/switches')({
  staticData: { breadcrumb: 'Switches' },
  component: () => <DeviceListLayout config={SWITCH_ROLE} />,
});
