import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/rack-brushes/decommissioned')({
  staticData: { breadcrumb: 'Decommissioned' },
  component: () => <DeviceListTable config={RACK_BRUSH_ROLE} decommissioned />,
});
