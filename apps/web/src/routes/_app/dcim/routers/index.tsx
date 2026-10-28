import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { ROUTER_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/routers/')({
  component: () => <DeviceListTable config={ROUTER_ROLE} />,
});
