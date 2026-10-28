import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { ROUTER_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/routers/decommissioned')({
  staticData: { breadcrumb: 'Decommissioned' },
  component: () => <DeviceListTable config={ROUTER_ROLE} decommissioned />,
});
