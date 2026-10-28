import { createFileRoute } from '@tanstack/react-router';
import { DeviceListLayout } from '~/components/devices/device-list-layout';
import { ROUTER_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/routers')({
  staticData: { breadcrumb: 'Routers' },
  component: () => <DeviceListLayout config={ROUTER_ROLE} />,
});
