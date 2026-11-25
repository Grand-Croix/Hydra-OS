import { airflowLabel } from '@repo/domain-ui/components/device-views';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { HardDrive, Pencil } from 'lucide-react';
import { DeviceRoleCountRows } from '~/components/devices/device-role-counts';
import { entityIcon } from '~/components/entity-chip';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { SummaryChip } from '~/components/summary-chips';
import { deviceModelListFilters } from '../-device-model-filters';

const parentRoute = getRouteApi('/_app/device-models/$modelId');

const DeviceModelIcon = entityIcon('deviceModel');

export const Route = createFileRoute('/_app/device-models/$modelId/')({
  component: DeviceModelOverview,
});

function DeviceModelOverview() {
  const model = parentRoute.useLoaderData();
  if (!model) return null;

  return (
    <FactGrid>
      <FactCard
        icon={DeviceModelIcon}
        title="Device model"
        action={
          <PermissionButtonLink
            resource="device-model"
            action="update"
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            to="/device-models/$modelId/edit"
            params={{ modelId: model.id }}
          >
            <Pencil className="mr-1 h-3 w-3" />
            Edit
          </PermissionButtonLink>
        }
      >
        <SummaryRow label="Manufacturer">
          <SummaryChip kind="manufacturer" summary={model.manufacturer} />
        </SummaryRow>
        <SummaryRow label="Model">{model.model}</SummaryRow>
        <SummaryRow label="Slug">{model.slug}</SummaryRow>
        <SummaryRow label="Description">{model.description}</SummaryRow>
        <SummaryRow label="Height (U)">{model.heightU}</SummaryRow>
        <SummaryRow label="Full depth">{model.isFullDepth ? 'Yes' : 'No'}</SummaryRow>
        <SummaryRow label="Form factor">{model.formFactor}</SummaryRow>
        <SummaryRow label="Max power (W)">{model.maxPowerW}</SummaryRow>
        <SummaryRow label="Airflow">{airflowLabel(model.airflow)}</SummaryRow>
      </FactCard>
      <FactCard icon={HardDrive} title="Devices">
        <DeviceRoleCountRows
          counts={model.devicesByRole}
          filters={deviceModelListFilters(model)}
          emptyMessage="No devices use this model."
        />
      </FactCard>
    </FactGrid>
  );
}
