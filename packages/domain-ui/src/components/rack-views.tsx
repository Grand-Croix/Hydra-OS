import {
  DcimRackFaceSchema,
  DcimRackStatusSchema,
  DeviceRoleSchema,
  type DcimRack,
  type DcimRackAssignment,
  type DeviceRoleSummary,
  type RackElevation as RackElevationData,
  type RackElevationUnit,
} from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import {
  RackElevation,
  type RackElevationDeviceView,
  type RackElevationTone,
} from '@repo/ui/components/rack-elevation';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import { getIpamStatusBadgeVariant, sentenceCase } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import { useRef, type ReactNode } from 'react';
import { useUrlPanel } from '../hooks/use-url-panel';
import { deviceKindForRole, type DeviceChipKind } from './tag-counts';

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

const DEVICE_KIND_TONE: Record<ReturnType<typeof deviceKindForRole>, RackElevationTone> = {
  server: 'compute',
  bridge: 'compute',
  switch: 'network',
  router: 'network',
  pdu: 'power',
  cdu: 'cooling',
  patchPanel: 'passive',
  rackBrush: 'passive',
  device: 'other',
};

export function deviceRoleTone(role: DeviceRoleSummary['role']): RackElevationTone {
  return DEVICE_KIND_TONE[deviceKindForRole(role)];
}

/** Groups the per-unit rows into one span per device and face, clipped to the rack like the occupancy rows. */
export function rackElevationLayout(units: RackElevationUnit[]) {
  const mounted = new Map<
    string,
    { device: DeviceRoleSummary; face: RackElevationUnit['face']; bottomUnit: number; spanU: number }
  >();
  for (const { unit, face, device } of units) {
    if (!device) continue;
    const key = `${face}:${device.id}`;
    const span = mounted.get(key);
    if (span) span.spanU += 1;
    else mounted.set(key, { device, face, bottomUnit: unit, spanU: 1 });
  }
  const unitNumbers = new Set(units.map((row) => row.unit));
  return {
    startingUnit: unitNumbers.size > 0 ? Math.min(...unitNumbers) : 1,
    heightU: unitNumbers.size,
    mounted: [...mounted.values()],
  };
}

export function RackElevationDrawing({
  elevation,
  isPending,
  highlightDeviceId,
  deviceView,
}: {
  elevation: RackElevationData | null;
  isPending: boolean;
  highlightDeviceId?: string;
  deviceView: (device: DeviceRoleSummary) => Pick<RackElevationDeviceView, 'icon' | 'link' | 'onSelect'>;
}) {
  const view = (device: DeviceRoleSummary, face: RackElevationUnit['face']) => ({
    ...deviceView(device),
    id: device.id,
    label: device.name,
    tone: deviceRoleTone(device.role),
    face,
  });
  const { startingUnit, heightU, mounted } = rackElevationLayout(elevation?.units ?? []);
  return (
    <RackElevation
      isPending={isPending}
      startingUnit={startingUnit}
      heightU={heightU}
      highlightDeviceId={highlightDeviceId}
      devices={mounted.map(({ device, face, ...span }) => ({ ...view(device, face), ...span }))}
      zeroU={(elevation?.zeroU ?? []).map((device) => view(device, device.face))}
    />
  );
}

/** Elevation chips that open the device's side panel on click; each app supplies its own chip icons, links and panels. */
/** Each device in the drawing once; a device spans one unit row per U and face. */
function elevationDevices(elevation: RackElevationData | null): DeviceRoleSummary[] {
  if (!elevation) return [];
  const all = [...elevation.units.flatMap((unit) => unit.device ?? []), ...elevation.zeroU];
  return [...new Map(all.map((device) => [device.id, device])).values()];
}

/** The drawing's `?panel=` side panel: the open device's kind comes from the elevation itself. */
export function useRackElevationPanel({
  elevation,
  icon,
  link,
  hasPanel,
}: {
  elevation: RackElevationData | null;
  icon: (kind: DeviceChipKind) => RackElevationDeviceView['icon'];
  link: (kind: DeviceChipKind, id: string) => RackElevationDeviceView['link'];
  hasPanel: (kind: DeviceChipKind) => boolean;
}) {
  const url = useUrlPanel();
  const openable = elevationDevices(elevation).filter((device) => hasPanel(deviceKindForRole(device.role)));
  const open = openable.find((device) => device.id === url.panelId);
  // Keeps the sheet mounted on its kind while it slides out after the id clears.
  const lastKind = useRef<DeviceChipKind | undefined>(undefined);
  if (open) lastKind.current = deviceKindForRole(open.role);

  const deviceView = (device: DeviceRoleSummary) => {
    const kind = deviceKindForRole(device.role);
    return {
      icon: icon(kind),
      link: link(kind, device.id),
      onSelect: hasPanel(kind) ? () => url.openPanel(device.id) : undefined,
    };
  };
  return {
    deviceView,
    panel: lastKind.current ? { kind: lastKind.current, id: open?.id } : undefined,
    closePanel: url.closePanel,
    stepPanel: (delta: 1 | -1) => url.stepPanel(openable, delta),
  };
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
