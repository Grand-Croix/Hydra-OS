import { DeviceStatusBadge } from '@repo/domain-ui/components/device-status-badge';
import { DeviceRoleBadge } from '@repo/domain-ui/components/device-views';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { Info, MapPin, Network } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { AddressChip } from '~/components/summary-chips';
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
      <>
        <DetailSection icon={Info} title={config.label}>
          <SummaryRow label="Role">
            <DeviceRoleBadge label={config.label} summary={config.roleSummary(device)} />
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
            <AddressChip summary={device.primaryIp4} empty={null} />
          </SummaryRow>
          <SummaryRow label="Primary IPv6">
            <AddressChip summary={device.primaryIp6} empty={null} />
          </SummaryRow>
          <SummaryRow label="OOB IP">
            <AddressChip summary={device.oobIp} empty={null} />
          </SummaryRow>
        </DetailSection>
      </>
    ),
    actions: (device) =>
      device.deletedAt ? null : (
        <ButtonLink variant="outline" {...config.edit(device.deviceId)}>
          Edit
        </ButtonLink>
      ),
    fullPage: (device) => config.detail(device.deviceId),
  });
}

export const switchPanel = devicePanel(SWITCH_ROLE);
export const routerPanel = devicePanel(ROUTER_ROLE);
export const pduPanel = devicePanel(PDU_ROLE);
export const cduPanel = devicePanel(CDU_ROLE);
export const patchPanelPanel = devicePanel(PATCH_PANEL_ROLE);
export const rackBrushPanel = devicePanel(RACK_BRUSH_ROLE);
