import { createFileRoute } from '@tanstack/react-router';
import { DeviceListLayout } from '~/components/devices/device-list-layout';
import { CDU_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/cdus')({
  staticData: { breadcrumb: 'CDUs' },
  component: () => <DeviceListLayout config={CDU_ROLE} />,
});
