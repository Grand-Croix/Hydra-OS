import {
  DcimRackFaceSchema,
  DcimRackStatusSchema,
  DeviceRoleSchema,
  type DcimRack,
  type DcimRackAssignment,
  type DeviceRoleSummary,
  type RackElevation,
  type RackElevationUnit,
} from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { DataTable } from '@repo/ui/components/data-table';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import { getIpamStatusBadgeVariant, sentenceCase } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import type { ReactNode } from 'react';

type RenderDevice = (device: DeviceRoleSummary) => ReactNode;

const DEVICE_ROLE_LABELS: Record<string, string> = {
  NetworkSwitch: 'Network switch',
  RackBrush: 'Rack brush',
  PatchPanel: 'Patch panel',
};

function labelled(values: readonly string[], label: (value: string) => string) {
  return values.map((value) => ({ value, label: label(value) }));
}

export const RACK_STATUS_OPTIONS = labelled(DcimRackStatusSchema.options, sentenceCase);
export const RACK_FACE_OPTIONS = labelled(DcimRackFaceSchema.options, sentenceCase);
export const DEVICE_ROLE_OPTIONS = labelled(DeviceRoleSchema.options, (role) => DEVICE_ROLE_LABELS[role] ?? role);

function optionLabel(options: { value: string; label: string }[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

export function rackFaceLabel(face: string): string {
  return optionLabel(RACK_FACE_OPTIONS, face);
}

export function deviceRoleLabel(role: string | null): string {
  return role ? optionLabel(DEVICE_ROLE_OPTIONS, role) : 'No role';
}

export function rackPositionLabel(position: number | null): string {
  return position === null ? '0U' : `U${position}`;
}

export function RackStatusBadge({ status }: { status: string }) {
  return <Badge variant={getIpamStatusBadgeVariant(status)}>{optionLabel(RACK_STATUS_OPTIONS, status)}</Badge>;
}

export function FacilityIdBadge({ facilityId }: { facilityId: string | null }) {
  return facilityId ? (
    <Badge variant="secondary" className="font-mono">
      #{facilityId}
    </Badge>
  ) : null;
}

export function RackSpaceBar({
  rack,
  detailed = false,
  className,
}: {
  rack: Pick<DcimRack, 'usedU' | 'heightU' | 'utilizationPct'>;
  detailed?: boolean;
  className?: string;
}) {
  return (
    <UtilizationBar
      percent={rack.utilizationPct}
      label={detailed ? `${rack.usedU} / ${rack.heightU}U · ${rack.utilizationPct}%` : undefined}
      className={className}
    />
  );
}

export function RackElevationTables({
  elevation,
  isPending,
  renderDevice,
}: {
  elevation: RackElevation | null;
  isPending: boolean;
  renderDevice: RenderDevice;
}) {
  const columns: ColumnDef<RackElevationUnit>[] = [
    {
      id: 'unit',
      header: 'Unit',
      size: 70,
      cell: ({ row }) => <span className="font-mono text-sm tabular-nums">U{row.original.unit}</span>,
    },
    {
      id: 'device',
      header: 'Device',
      cell: ({ row }) => (row.original.device ? renderDevice(row.original.device) : '—'),
    },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {RACK_FACE_OPTIONS.map(({ value: face, label }) => (
          <div key={face} className="space-y-2">
            <p className="text-sm font-medium">{label}</p>
            <DataTable
              columns={columns}
              data={(elevation?.units ?? []).filter((unit) => unit.face === face).reverse()}
              enablePagination={false}
              emptyMessage={isPending ? 'Loading…' : 'No units'}
            />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">0U devices</p>
        {elevation && elevation.zeroU.length > 0 ? (
          <div className="flex flex-wrap gap-2">{elevation.zeroU.map((device) => renderDevice(device))}</div>
        ) : (
          <p className="text-text-muted text-sm">No devices racked without a position.</p>
        )}
      </div>
    </div>
  );
}

export function rackAssignmentColumns({
  renderDevice,
  renderModel,
}: {
  renderDevice: RenderDevice;
  renderModel: (model: DcimRackAssignment['deviceModel']) => ReactNode;
}): ColumnDef<DcimRackAssignment>[] {
  return [
    { id: 'name', header: 'Name', cell: ({ row }) => renderDevice(row.original.device) },
    { id: 'role', header: 'Role', cell: ({ row }) => deviceRoleLabel(row.original.device.role) },
    { id: 'model', header: 'Model', cell: ({ row }) => renderModel(row.original.deviceModel) },
    {
      id: 'position',
      header: 'Position',
      cell: ({ row }) => <span className="font-mono text-sm">{rackPositionLabel(row.original.position)}</span>,
    },
    { id: 'face', header: 'Face', cell: ({ row }) => rackFaceLabel(row.original.face) },
    { id: 'heightU', header: 'Height (U)', cell: ({ row }) => row.original.heightU },
  ];
}
