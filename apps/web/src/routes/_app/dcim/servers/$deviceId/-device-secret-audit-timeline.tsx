import type { DeviceSecretAuditEvent } from '@repo/api-client';
import { DeviceSecretAuditCard, deviceSecretAuditColumns } from '@repo/domain-ui/components/device-secret-audit-card';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { tsr } from '~/lib/api';

export function DeviceSecretAuditTimeline({ deviceId }: { deviceId: string }) {
  const table = useServerTable<DeviceSecretAuditEvent>({
    name: 'device-secret-audit',
    columns: deviceSecretAuditColumns,
  });

  const query = tsr.listDeviceSecretAuditEvents.useQuery({
    queryKey: ['server', deviceId, 'secret-audit', table.query],
    queryData: { params: { deviceId }, query: table.query },
  });

  return (
    <DeviceSecretAuditCard
      table={table}
      rows={query.data?.status === 200 ? query.data.body.data : []}
      meta={query.data?.status === 200 ? query.data.body.meta : undefined}
      isPending={query.isPending}
    />
  );
}
