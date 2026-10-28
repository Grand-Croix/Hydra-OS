import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { PDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/pdus/')({
  component: () => <DeviceListTable config={PDU_ROLE} />,
});
