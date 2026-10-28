import { createFileRoute } from '@tanstack/react-router';
import { DeviceListTable } from '~/components/devices/device-list-table';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/patch-panels/decommissioned')({
  staticData: { breadcrumb: 'Decommissioned' },
  component: () => <DeviceListTable config={PATCH_PANEL_ROLE} decommissioned />,
});
