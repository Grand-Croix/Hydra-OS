import { createFileRoute } from '@tanstack/react-router';
import { DeviceListLayout } from '~/components/devices/device-list-layout';
import { PDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/pdus')({
  staticData: { breadcrumb: 'PDUs' },
  component: () => <DeviceListLayout config={PDU_ROLE} />,
});
