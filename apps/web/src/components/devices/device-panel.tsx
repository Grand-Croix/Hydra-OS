import type { DeviceCore, Server, ZoneControllerResponse } from '@repo/api-client';
import { DeviceStatusBadge } from '@repo/domain-ui/components/device-status-badge';
import { DeviceRoleBadge } from '@repo/domain-ui/components/device-views';
import { deviceRoleLabel } from '@repo/domain-ui/components/rack-views';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { capitalizeFirstLetter, formatSize, getZoneControllerStatusBadgeVariant } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Cpu, Info, MapPin, Network, RadioTower, Tag } from 'lucide-react';
import type { ReactNode } from 'react';
import { entityIcon } from '~/components/entity-chip';
import { AddressChip } from '~/components/summary-chips';
import { usePermissions } from '~/hooks/use-permissions';
import { DeviceLocationPath, DeviceModelChip } from './device-chips';
import {
  CDU_ROLE,
  PATCH_PANEL_ROLE,
  PDU_ROLE,
  RACK_BRUSH_ROLE,
  ROUTER_ROLE,
  SWITCH_ROLE,
  type DeviceRoleConfig,
  type RoleDevice,
} from './device-roles';
import { SERVER_TAB_SOURCE, ZCTRL_TAB_SOURCE } from './device-tab-sources';
import { useDeviceAccess } from './use-device-access';

type PanelDevice = Pick<
  DeviceCore,
  'deviceModel' | 'serial' | 'zone' | 'rackAssignment' | 'primaryIp4' | 'primaryIp6' | 'oobIp' | 'tags'
>;

/** Role, model, location, addressing and tag sections every device side panel starts with. */
function DeviceCoreSections({
  label,
  summary,
  device,
  children,
}: {
  label: string;
  summary: string | null;
  device: PanelDevice;
  children?: ReactNode;
}) {
  return (
    <>
      <DetailSection icon={Info} title={label}>
        <SummaryRow label="Role">
          <DeviceRoleBadge label={label} summary={summary} />
        </SummaryRow>
        <SummaryRow label="Model">
          <DeviceModelChip model={device.deviceModel} />
        </SummaryRow>
        <SummaryRow label="Serial">{device.serial}</SummaryRow>
      </DetailSection>
      <DetailSection icon={MapPin} title="Location">
        <SummaryRow label="Path">
          <DeviceLocationPath device={device} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Network} title="Addressing">
        <SummaryRow label="Primary IPv4">
          <AddressChip summary={device.primaryIp4} />
        </SummaryRow>
        <SummaryRow label="Primary IPv6">
          <AddressChip summary={device.primaryIp6} />
        </SummaryRow>
        <SummaryRow label="OOB IP">
          <AddressChip summary={device.oobIp} />
        </SummaryRow>
      </DetailSection>
      {children}
      <DetailSection icon={Tag} title="Tags">
        <TagChips tags={device.tags} />
      </DetailSection>
    </>
  );
}

function EditDeviceLink<D extends RoleDevice>({ config, deviceId }: { config: DeviceRoleConfig<D>; deviceId: string }) {
  const { canEdit, pending } = useDeviceAccess();
  if (!canEdit) return null;
  return (
    <ButtonLink variant="outline" disabled={pending} {...config.edit(deviceId)}>
      Edit
    </ButtonLink>
  );
}

function devicePanel<D extends RoleDevice>(config: DeviceRoleConfig<D>) {
  return definePanel<D>(entityIcon(config.kind), {
    useItem: config.useItem,
    title: (device) => device.nickname || device.name,
    status: (device) => <DeviceStatusBadge status={device.status} />,
    counts: (device) => [
      config.passive
        ? { label: 'Front ports', value: device.counts.frontPorts }
        : { label: 'Interfaces', value: device.counts.interfaces },
      { label: 'Cables', value: device.counts.cables },
    ],
    sections: (device) => (
      <DeviceCoreSections label={config.label} summary={config.roleSummary(device)} device={device} />
    ),
    actions: (device) => (device.deletedAt ? null : <EditDeviceLink config={config} deviceId={device.deviceId} />),
    fullPage: (device) => config.detail(device.deviceId),
  });
}

export const switchPanel = devicePanel(SWITCH_ROLE);
export const routerPanel = devicePanel(ROUTER_ROLE);
export const pduPanel = devicePanel(PDU_ROLE);
export const cduPanel = devicePanel(CDU_ROLE);
export const patchPanelPanel = devicePanel(PATCH_PANEL_ROLE);
export const rackBrushPanel = devicePanel(RACK_BRUSH_ROLE);

const coreCounts = (device: Pick<DeviceCore, 'counts'>) => [
  { label: 'Interfaces', value: device.counts.interfaces },
  { label: 'Cables', value: device.counts.cables },
];

const gpuSummary = (server: Server) => {
  const { count, model } = server.specs.gpu;
  return count && model ? `${count}× ${model}` : null;
};

function ServerEditAction({ deviceId }: { deviceId: string }) {
  const { can, isLoading } = usePermissions();
  if (!isLoading && !can('device', 'update')) return null;
  return (
    <ButtonLink variant="outline" to="/dcim/servers/$deviceId/settings" params={{ deviceId }} disabled={isLoading}>
      Edit
    </ButtonLink>
  );
}

export const serverPanel = definePanel<Server>(entityIcon('server'), {
  useItem: SERVER_TAB_SOURCE.useItem,
  title: (server) => server.dcim.nickname || server.name,
  status: (server) => <DeviceStatusBadge status={server.status.label} />,
  counts: coreCounts,
  sections: (server) => (
    <DeviceCoreSections label="Server" summary={gpuSummary(server)} device={server}>
      <DetailSection icon={Cpu} title="Hardware">
        <SummaryRow label="GPU">{gpuSummary(server)}</SummaryRow>
        <SummaryRow label="CPU">{server.specs.cpu.model}</SummaryRow>
        <SummaryRow label="Memory">{formatSize(server.specs.memory.total, 'GB', 2)}</SummaryRow>
        <SummaryRow label="Listed">
          <Badge variant={server.listing.isActive ? 'default' : 'outline'}>
            {server.listing.isActive ? 'Listed' : 'Unlisted'}
          </Badge>
        </SummaryRow>
      </DetailSection>
    </DeviceCoreSections>
  ),
  actions: (server) => (server.deletedAt ? null : <ServerEditAction deviceId={server.id} />),
  fullPage: (server) => linkOptions({ to: '/dcim/servers/$deviceId', params: { deviceId: server.id } }),
});

export const zctrlPanel = definePanel<ZoneControllerResponse>(entityIcon('bridge'), {
  useItem: ZCTRL_TAB_SOURCE.useItem,
  title: (zctrl) => zctrl.name,
  status: (zctrl) => (
    <Badge variant={getZoneControllerStatusBadgeVariant(zctrl.status)}>{capitalizeFirstLetter(zctrl.status)}</Badge>
  ),
  counts: coreCounts,
  // `label` is the display name of the stored zone controller device role.
  sections: (zctrl) => (
    <DeviceCoreSections label={deviceRoleLabel('Bridge')} summary={zctrl.type} device={zctrl}>
      <DetailSection icon={RadioTower} title="Presence">
        <SummaryRow label="Online">
          <Badge variant={zctrl.online ? 'success' : 'destructive'}>{zctrl.online ? 'Online' : 'Offline'}</Badge>
        </SummaryRow>
        <SummaryRow label="Leader">{zctrl.is_leader ? 'Yes' : 'No'}</SummaryRow>
      </DetailSection>
    </DeviceCoreSections>
  ),
  fullPage: (zctrl) => linkOptions({ to: '/dcim/zctrls/$zctrlId', params: { zctrlId: zctrl.id } }),
});
