import type { DeviceModelDetail } from '@repo/api-client';
import { airflowLabel, deviceModelLabel } from '@repo/domain-ui/components/device-views';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { linkOptions } from '@tanstack/react-router';
import { HardDrive, Info } from 'lucide-react';

import { definePanel } from '@repo/ui/components/entity-panel';
import { DeviceRoleCountRows } from '~/components/devices/device-role-counts';
import { entityIcon } from '~/components/entity-chip';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';
import { deviceModelListFilters } from './-device-model-filters';

function useDeviceModel(id: string) {
  const { data, isPending } = tsr.getDeviceModel.useQuery({
    queryKey: ['device-model', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const deviceModelPanel = definePanel<DeviceModelDetail>(entityIcon('deviceModel'), {
  useItem: useDeviceModel,
  title: (model) => deviceModelLabel(model),
  counts: (model) => [{ label: 'Devices', value: model.deviceCount }],
  sections: (model) => (
    <>
      <DetailSection icon={Info} title="Device model">
        <SummaryRow label="Manufacturer">
          <SummaryChip kind="manufacturer" summary={model.manufacturer} />
        </SummaryRow>
        <SummaryRow label="Form factor">{model.formFactor}</SummaryRow>
        <SummaryRow label="Height (U)">{model.heightU}</SummaryRow>
        <SummaryRow label="Full depth">{model.isFullDepth ? 'Yes' : 'No'}</SummaryRow>
        <SummaryRow label="Max power (W)">{model.maxPowerW}</SummaryRow>
        <SummaryRow label="Airflow">{airflowLabel(model.airflow)}</SummaryRow>
        <SummaryRow label="Slug">{model.slug}</SummaryRow>
        <SummaryRow label="Description">{model.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={HardDrive} title="Devices">
        <DeviceRoleCountRows
          counts={model.devicesByRole}
          filters={deviceModelListFilters(model)}
          emptyMessage="No devices use this model."
        />
      </DetailSection>
    </>
  ),
  actions: (model) => (
    <PermissionButtonLink
      resource="device-model"
      action="update"
      variant="outline"
      to="/device-models/$modelId/edit"
      params={{ modelId: model.id }}
    >
      Edit
    </PermissionButtonLink>
  ),
  fullPage: (model) => linkOptions({ to: '/device-models/$modelId', params: { modelId: model.id } }),
});
