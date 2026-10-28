import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { SWITCH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/switches/decommissioned')({
  staticData: { breadcrumb: 'Decommissioned' },
  component: () => <DeviceListTable config={SWITCH_ROLE} decommissioned />,
});
