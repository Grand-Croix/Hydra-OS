import { type ZoneTelemetryDeviceRole, type ZoneTelemetrySettings } from '@repo/api-client';
import { ZoneSnmpCredentialsCard } from '@repo/domain-ui/components/zone-snmp-credentials-card';
import { ZoneTelemetryDevicesCard } from '@repo/domain-ui/components/zone-telemetry-devices-card';
import { ZoneTelemetrySettingsForm } from '@repo/domain-ui/components/zone-telemetry-settings-form';
import { httpStatusOf, isNotFoundError } from '@repo/domain-ui/hooks/api-errors';
import { Card, CardContent } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, Navigate } from '@tanstack/react-router';
import { type EntityKind, entityLink } from '~/components/entity-chip';
import { tsr } from '~/lib/api';

const ROLE_KINDS: Record<ZoneTelemetryDeviceRole, EntityKind> = {
  Server: 'server',
  PDU: 'pdu',
  CDU: 'cdu',
  Switch: 'switch',
};

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/telemetry')({
  staticData: { breadcrumb: 'Telemetry' },
  component: ZoneTelemetryPage,
});

function ZoneTelemetryPage() {
  const { zoneId } = Route.useParams();
  const queryClient = useQueryClient();
  const queryKey = ['zone', zoneId, 'telemetry-settings'];

  const { data, error, isPending, isError } = tsr.getZoneTelemetrySettings.useQuery({
    queryKey,
    queryData: { params: { zoneId } },
  });
  const updateMutation = tsr.updateZoneTelemetrySettings.useMutation({
    meta: { successMessage: 'Telemetry settings updated' },
  });

  if (isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (isNotFoundError(error)) return <Navigate to="/dcim/zones/$zoneId" params={{ zoneId }} replace />;

  if (isError || data.status !== 200) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-destructive">Failed to load telemetry settings. Try refreshing the page.</p>
        </CardContent>
      </Card>
    );
  }

  const onSave = async (body: ZoneTelemetrySettings) => {
    try {
      await updateMutation.mutateAsync({ params: { zoneId }, body });
      await queryClient.invalidateQueries({ queryKey });
    } catch {
      // Surfaced by the global mutation error toast (see main.tsx).
    }
  };

  return (
    <div className="space-y-4">
      <ZoneTelemetrySettingsForm response={data.body} isSaving={updateMutation.isPending} onSave={onSave} />

      <ZoneSnmpCredentialsCard
        onApply={async (body) => {
          try {
            const res = await tsr.writeZoneSnmpCredentials.mutate({ params: { zoneId }, body });
            return res.status === 200
              ? { ok: true, usingDefault: res.body.written }
              : { ok: false, status: res.status };
          } catch (error) {
            return { ok: false, status: httpStatusOf(error) ?? 0 };
          }
        }}
      />

      <ZoneTelemetryDevicesCard
        zoneId={zoneId}
        listDevices={async (query) => {
          const res = await tsr.listZoneTelemetryDevices.query({ params: { zoneId }, query });
          return res.status === 200 ? res.body : null;
        }}
        setMonitoringPaused={async (deviceId, monitoringPaused) => {
          const res = await tsr.updateZoneTelemetryDevice.mutate({
            params: { zoneId, deviceId },
            body: { monitoringPaused },
          });
          return res.status === 200;
        }}
        renderName={(device) => (
          <Link {...entityLink(ROLE_KINDS[device.role], device.id)} className="text-primary hover:underline">
            {device.name}
          </Link>
        )}
      />
    </div>
  );
}
