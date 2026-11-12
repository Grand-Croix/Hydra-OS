import type { DevicePrimaryIp } from '@repo/api-client';
import { DeviceRoleBadge, PduPowerUtilizationCard } from '@repo/domain-ui/components/device-views';
import { rackFaceLabel, rackPositionLabel } from '@repo/domain-ui/components/rack-views';
import { ButtonLink } from '@repo/ui/components/button-link';
import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { IdCard, MapPin, Network, Pencil } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { AddressChip, SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';
import { SessionsTable } from '~/routes/_app/bgp/-sessions-table';
import { DeviceModelChip } from './device-chips';
import type { DeviceRoleConfig, RoleDevice } from './device-roles';
import { useDeviceAccess } from './use-device-access';

function PrimaryIpRow({ label, ip }: { label: string; ip: DevicePrimaryIp | null }) {
  return (
    <SummaryRow label={label}>
      {ip && (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <AddressChip summary={ip} />
          <SummaryChip kind="vrf" summary={ip.vrf} empty={null} />
          <SummaryChip kind="zone" summary={ip.zone} empty={null} />
        </span>
      )}
    </SummaryRow>
  );
}

/** Rendered only when the device has sessions, so a switch without BGP keeps a short overview. */
function RelatedBgpSessions({ deviceId }: { deviceId: string }) {
  const { data } = tsr.listBgpSessions.useQuery({
    queryKey: ['bgp-sessions', 'device-count', deviceId],
    queryData: { query: { deviceId, pageSize: 1 } },
  });
  if (data?.status !== 200 || data.body.meta.totalItems === 0) return null;
  return (
    <SessionsTable
      name="device-bgp-sessions"
      filter={{ deviceId }}
      hide="device"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Network className="h-5 w-5" />
            BGP sessions
          </CardTitle>
          <CardDescription>Sessions this device takes part in.</CardDescription>
        </CardHeader>
      }
    />
  );
}

function PduPowerUtilization({ deviceId }: { deviceId: string }) {
  const { data, isPending } = tsr.getPduPowerUtilization.useQuery({
    queryKey: ['pdu', deviceId, 'power-utilization'],
    queryData: { params: { deviceId } },
  });
  const body = data?.status === 200 ? data.body : undefined;
  return (
    <PduPowerUtilizationCard
      body={body}
      isPending={isPending}
      renderInlet={(inlet) => <EntityChip kind="powerPort" id={inlet.id} label={inlet.name} />}
    />
  );
}

export function DeviceOverview<D extends RoleDevice>({
  config,
  deviceId,
}: {
  config: DeviceRoleConfig<D>;
  deviceId: string;
}) {
  const { item: device } = config.useItem(deviceId);
  const access = useDeviceAccess();
  if (!device) return null;
  const { rackAssignment } = device;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FactCard
          icon={IdCard}
          title="Identity"
          action={
            !device.deletedAt &&
            access.canEdit && (
              <ButtonLink
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                disabled={access.pending}
                {...config.edit(deviceId)}
              >
                <Pencil className="mr-1 h-3 w-3" />
                Edit
              </ButtonLink>
            )
          }
        >
          <SummaryRow label="Name">{device.name}</SummaryRow>
          <SummaryRow label="Nickname">{device.nickname}</SummaryRow>
          <SummaryRow label="Role">
            <DeviceRoleBadge label={config.label} summary={config.roleSummary(device)} />
          </SummaryRow>
          <SummaryRow label="Model">
            <DeviceModelChip model={device.deviceModel} />
          </SummaryRow>
          <SummaryRow label="Serial">{device.serial}</SummaryRow>
          <SummaryRow label="Asset tag">{device.assetTag}</SummaryRow>
          <SummaryRow label="Description">
            {device.description && <span className="whitespace-pre-line">{device.description}</span>}
          </SummaryRow>
        </FactCard>
        <FactCard icon={MapPin} title="Location">
          <SummaryRow label="Region">
            <SummaryChip kind="region" summary={device.zone?.region ?? null} />
          </SummaryRow>
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={device.zone} />
          </SummaryRow>
          <SummaryRow label="Rack">
            {rackAssignment && <EntityChip kind="rack" id={rackAssignment.rack.id} label={rackAssignment.rack.name} />}
          </SummaryRow>
          <SummaryRow label="Position">{rackAssignment && rackPositionLabel(rackAssignment.position)}</SummaryRow>
          <SummaryRow label="Face">{rackAssignment && rackFaceLabel(rackAssignment.face)}</SummaryRow>
          <SummaryRow label="Supplier">
            <SummaryChip kind="organization" summary={device.supplier} />
          </SummaryRow>
        </FactCard>
        <FactCard icon={Network} title="Addressing">
          <PrimaryIpRow label="Primary IPv4" ip={device.primaryIp4} />
          <PrimaryIpRow label="Primary IPv6" ip={device.primaryIp6} />
          <PrimaryIpRow label="OOB IP" ip={device.oobIp} />
        </FactCard>
        <FactCard icon={entityIcon(config.kind)} title={config.label}>
          {config.facts(device)}
        </FactCard>
      </div>
      {config.kind === 'pdu' && <PduPowerUtilization deviceId={deviceId} />}
      <RelatedBgpSessions deviceId={deviceId} />
    </div>
  );
}
