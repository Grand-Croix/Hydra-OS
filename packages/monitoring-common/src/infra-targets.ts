import { isRecord } from '@repo/utils';

export const KIND_SERVER = 'server';
export const KIND_PDU = 'pdu';
export const KIND_CDU = 'cdu';
export const KIND_SWITCH = 'switch';
// the switch os profiles telegraf-manager can poll; the zone controller detects one per switch from its device type
export const SWITCH_NOS = ['cumulus', 'nvos', 'sonic'] as const;
export type SwitchNos = (typeof SWITCH_NOS)[number];

export const ROLE_TO_KIND: Record<string, string> = {
  pdu: KIND_PDU,
  'rack-pdu': KIND_PDU,
  cdu: KIND_CDU,
  'coolant-distribution-unit': KIND_CDU,
  // Switches and routers have no BMC, and the KIND_SERVER fallback would BMC-probe an address
  // that doesn't exist. The hub collapses NetworkSwitch/Switch/Router to this one slug.
  'network-switch': KIND_SWITCH,
};

const ROLE_KEYS = ['role', 'device_role'] as const;

export function extractRole(deviceData: unknown): string | null {
  if (!isRecord(deviceData)) return null;
  for (const key of ROLE_KEYS) {
    const value = deviceData[key];
    if (isRecord(value)) {
      const slug = value.slug;
      const name = value.name;
      const chosen = slug ? slug : name ? name : null;
      if (chosen) {
        return String(chosen).toLowerCase();
      }
    } else if (typeof value === 'string' && value.length > 0) {
      return value.toLowerCase();
    }
  }
  return null;
}

export function classifyRole(role: string | null | undefined): string {
  if (role === null || role === undefined) return KIND_SERVER;
  return ROLE_TO_KIND[role.toLowerCase()] ?? KIND_SERVER;
}

export interface ClassifiedTarget {
  deviceId: string;
  role: string | null;
  kind: string;
}

export interface InfraTargetsCache {
  scan(pattern: string, jobId?: string): Promise<string[]>;
  get(key: string, jobId?: string): Promise<string | null>;
}

export interface InfraTargetsDeps {
  iterActiveDeviceIds(cache: InfraTargetsCache, jobId?: string): AsyncIterable<string>;
  getCachedDeviceTelemetry(
    cache: InfraTargetsCache,
    deviceId: string,
    jobId?: string,
  ): Promise<Record<string, unknown> | null>;
}

export async function* iterClassifiedTargets(
  cache: InfraTargetsCache,
  deps: InfraTargetsDeps,
  jobId = '',
): AsyncIterableIterator<ClassifiedTarget> {
  for await (const deviceId of deps.iterActiveDeviceIds(cache, jobId)) {
    const data = await deps.getCachedDeviceTelemetry(cache, deviceId, jobId);
    const role = extractRole(data);
    yield { deviceId, role, kind: classifyRole(role) };
  }
}
