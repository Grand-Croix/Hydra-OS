import type { DeviceCore } from '@repo/api-client';
import { deviceModelHeight, deviceModelLabel, rackPlacementLabel } from '@repo/domain-ui/components/device-views';
import { ChevronRight } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';

/** `Nvidia SN2201 · 1U` */
export function DeviceModelChip({ model }: { model: DeviceCore['deviceModel'] }) {
  if (!model) return <EmptyCell />;
  return (
    <EntityChip kind="deviceModel" id={model.id} label={deviceModelLabel(model)} secondary={deviceModelHeight(model)} />
  );
}

/** `Region › Zone › Rack › U36 Front`; a device racked without a position ends in `0U`. */
export function DeviceLocationPath({ device }: { device: Pick<DeviceCore, 'zone' | 'rackAssignment'> }) {
  const { zone, rackAssignment } = device;
  const parts: { key: string; node: ReactNode }[] = [];
  if (zone?.region) parts.push({ key: 'region', node: <SummaryChip kind="region" summary={zone.region} /> });
  if (zone) parts.push({ key: 'zone', node: <SummaryChip kind="zone" summary={zone} /> });
  if (rackAssignment) {
    parts.push({
      key: 'rack',
      node: <EntityChip kind="rack" id={rackAssignment.rack.id} label={rackAssignment.rack.name} />,
    });
    parts.push({
      key: 'position',
      node: <span className="font-mono text-sm">{rackPlacementLabel(rackAssignment)}</span>,
    });
  }
  if (parts.length === 0) return <EmptyCell />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {parts.map((part, index) => (
        <Fragment key={part.key}>
          {index > 0 && <ChevronRight className="text-text-muted h-3.5 w-3.5" />}
          {part.node}
        </Fragment>
      ))}
    </span>
  );
}
