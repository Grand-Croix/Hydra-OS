import {
  TagObjectTypeSchema,
  type DcimCableTerminationType,
  type TagCounts,
  type TagObjectTypeValue,
} from '@repo/api-client';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';

/** Display order of the per-type tables on a tag page and of the type filter options. */
export const TAG_OBJECT_TYPES: readonly TagObjectTypeValue[] = TagObjectTypeSchema.options;

/** Chip kind per object type; DEVICE rows refine this through `deviceKindForRole`. */
export const TAG_OBJECT_TYPE_KINDS = {
  DEVICE: 'device',
  INTERFACE: 'interface',
  PREFIX: 'prefix',
  VLAN: 'vlan',
  VRF: 'vrf',
  IP_ADDRESS: 'ipAddress',
  ZONE: 'zone',
  CLUSTER: 'cluster',
  CONSOLE_PORT: 'consolePort',
  CONSOLE_SERVER_PORT: 'consoleServerPort',
  IP_RANGE: 'ipRange',
  CABLE: 'cable',
  POWER_PORT: 'powerPort',
  POWER_OUTLET: 'powerOutlet',
  FRONT_PORT: 'frontPort',
  REAR_PORT: 'rearPort',
  RACK: 'rack',
  CIRCUIT: 'circuit',
} as const satisfies Record<TagObjectTypeValue, string>;

/** Chip kind for the port a cable end lands on, per termination type. */
export const TERMINATION_KINDS = {
  INTERFACE: 'interface',
  CONSOLE_PORT: 'consolePort',
  CONSOLE_SERVER_PORT: 'consoleServerPort',
  POWER_PORT: 'powerPort',
  POWER_OUTLET: 'powerOutlet',
  FRONT_PORT: 'frontPort',
  REAR_PORT: 'rearPort',
  CIRCUIT_TERMINATION: 'circuitTermination',
} as const satisfies Record<DcimCableTerminationType, string>;

export type DeviceChipKind =
  | 'server'
  | 'bridge'
  | 'switch'
  | 'router'
  | 'pdu'
  | 'cdu'
  | 'patchPanel'
  | 'rackBrush'
  | 'device';

const DEVICE_KIND_BY_ROLE: Partial<Record<string, DeviceChipKind>> = {
  Server: 'server',
  Bridge: 'bridge',
  Switch: 'switch',
  NetworkSwitch: 'switch',
  Router: 'router',
  PDU: 'pdu',
  CDU: 'cdu',
  PatchPanel: 'patchPanel',
  RackBrush: 'rackBrush',
};

/** Chip kind for a device row: its role-specific page; `device` (unlinked) only for role-less devices. */
export function deviceKindForRole(role: string | null | undefined): DeviceChipKind {
  return (role && DEVICE_KIND_BY_ROLE[role]) || 'device';
}

export const TAG_OBJECT_TYPE_LABELS: Record<TagObjectTypeValue, { singular: string; plural: string }> = {
  DEVICE: { singular: 'Device', plural: 'Devices' },
  INTERFACE: { singular: 'Interface', plural: 'Interfaces' },
  PREFIX: { singular: 'Prefix', plural: 'Prefixes' },
  VLAN: { singular: 'VLAN', plural: 'VLANs' },
  VRF: { singular: 'VRF', plural: 'VRFs' },
  IP_ADDRESS: { singular: 'IP address', plural: 'IP addresses' },
  ZONE: { singular: 'Zone', plural: 'Zones' },
  CLUSTER: { singular: 'Cluster', plural: 'Clusters' },
  CONSOLE_PORT: { singular: 'Console port', plural: 'Console ports' },
  CONSOLE_SERVER_PORT: { singular: 'Console server port', plural: 'Console server ports' },
  IP_RANGE: { singular: 'IP range', plural: 'IP ranges' },
  CABLE: { singular: 'Cable', plural: 'Cables' },
  POWER_PORT: { singular: 'Power port', plural: 'Power ports' },
  POWER_OUTLET: { singular: 'Power outlet', plural: 'Power outlets' },
  FRONT_PORT: { singular: 'Front port', plural: 'Front ports' },
  REAR_PORT: { singular: 'Rear port', plural: 'Rear ports' },
  RACK: { singular: 'Rack', plural: 'Racks' },
  CIRCUIT: { singular: 'Circuit', plural: 'Circuits' },
};

/** Per-type entries with at least one assignment, in display order. */
export function countEntries(counts: TagCounts) {
  return TAG_OBJECT_TYPES.flatMap((type) => {
    const value = counts.byObjectType[type];
    return value ? [{ label: TAG_OBJECT_TYPE_LABELS[type].plural, value }] : [];
  });
}

/** Total assignment count; the per-type breakdown shows on hover. */
export function TagCountCell({ counts }: { counts: TagCounts }) {
  const entries = countEntries(counts);
  if (entries.length === 0) return <span className="text-text-muted">0</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="tabular-nums">{counts.total.toLocaleString()}</span>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5">
          {entries.map(({ label, value }) => (
            <div key={label} className="flex justify-between gap-4">
              <span>{label}</span>
              <span className="tabular-nums">{value.toLocaleString()}</span>
            </div>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
