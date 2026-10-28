import { createFileRoute } from '@tanstack/react-router';
import { DeviceListLayout } from '~/components/devices/device-list-layout';
import { PATCH_PANEL_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/patch-panels')({
  staticData: { breadcrumb: 'Patch Panels' },
  component: () => <DeviceListLayout config={PATCH_PANEL_ROLE} />,
});
