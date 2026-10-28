import { createFileRoute } from '@tanstack/react-router';
import { DeviceListLayout } from '~/components/devices/device-list-layout';
import { RACK_BRUSH_ROLE } from '~/components/devices/device-roles';

export const Route = createFileRoute('/_app/dcim/rack-brushes')({
  staticData: { breadcrumb: 'Rack Brushes' },
  component: () => <DeviceListLayout config={RACK_BRUSH_ROLE} />,
});
