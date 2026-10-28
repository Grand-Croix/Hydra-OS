import { DeviceNetplanQuerySchema, type NetplanPhase } from '@repo/api-client';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { DeviceInterfaces } from '~/components/device-interfaces';
import { DeviceNetplanContent } from '~/components/device-netplan-content';

const parentRoute = getRouteApi('/_app/dcim/servers/$deviceId');

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/networking')({
  validateSearch: DeviceNetplanQuerySchema,
  staticData: { breadcrumb: 'Networking' },
  component: ServerNetworking,
});

function ServerNetworking() {
  const device = parentRoute.useLoaderData();
  const { phase } = Route.useSearch();
  const navigate = Route.useNavigate();
  useDocumentTitle(`${device.dcim?.nickname || device.name} - Networking`);

  const changePhase = (nextPhase: NetplanPhase) => {
    void navigate({ search: (previous) => ({ ...previous, phase: nextPhase }), replace: true });
  };

  return (
    <div className="space-y-4">
      <DeviceInterfaces
        deviceId={device.id}
        description="Server network interface configuration"
        emptyDescription="No network interfaces are configured for this server."
      />
      <DeviceNetplanContent deviceId={device.id} phase={phase} onPhaseChange={changePhase} />
    </div>
  );
}
