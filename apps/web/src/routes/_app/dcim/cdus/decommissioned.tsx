import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { CDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/cdus/decommissioned')({
  staticData: { breadcrumb: 'Decommissioned' },
  component: () => <DeviceListTable config={CDU_ROLE} decommissioned />,
});
