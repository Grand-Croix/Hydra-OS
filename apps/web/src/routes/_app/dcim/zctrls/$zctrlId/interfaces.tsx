import { createFileRoute, getRouteApi } from '@tanstack/react-router';

import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { DeviceInterfaces } from '~/components/device-interfaces';

const parentRoute = getRouteApi('/_app/dcim/zctrls/$zctrlId');

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/interfaces')({
  staticData: { breadcrumb: 'Interfaces' },
  component: ZctrlInterfaces,
});

function ZctrlInterfaces() {
  const zctrl = parentRoute.useLoaderData();
  useDocumentTitle(zctrl.name ?? 'Zone Controller');

  return (
    <DeviceInterfaces
      deviceId={zctrl.id}
      description="Zone controller network interface configuration"
      emptyDescription="No network interfaces are configured for this zone controller."
    />
  );
}
