// Devices sorted by device_id (string sort, NOT numeric) for byte-identical output — the writer's hash-based change detection relies on it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CHASSIS_STATUS_MEASUREMENTS, KIND_PDU } from '@repo/monitoring-common';
import * as nunjucks from 'nunjucks';

import { resolveAssetsDir } from '../../config/telegraf-manager.config';
import { cduMeasurements } from '../common/cdu-scrape-plan.service';
import { GpuLayout, type VendorHints } from '../common/device-vendor-hints';
import { ALL_MEASUREMENTS, INFO_MEASUREMENTS, buildGroupedScrapePlan } from '../common/scrape-plan.service';
import { CORRECTED_LABELS, RESOLVED_LABELS } from './resolved-labels';

import { PDU_PROFILES } from './pdu-snmp-profiles';
import { STATIC_LABELS } from './static-labels';

const TEMPLATE_NAME = 'owned-devices.conf.njk';

// Exporter dimension label per SNMP table for index-synthesised row labels; mirrors the tag name on
// tables that read a name column so both paths land on the same label.
const DIMENSION_BY_TABLE: Readonly<Record<string, string>> = {
  pdu_phase: 'phase',
  pdu_branch: 'branch',
  pdu_outlet: 'outlet',
  pdu_inlet: 'inlet',
  pdu_line: 'line',
  pdu_sensor: 'sensor',
};

export interface RowLabelProcessor {
  vendor: string;
  measurement: string;
  dimension: string;
  pattern: string;
  replacement: string;
}

// `suffix` completes the status_/loss_/response_time_ field names; the _api tail on ipmi/private
// (and its absence on public) matches the exporter.
export const ICMP_FAMILIES: ReadonlyArray<{ family: string; suffix: string }> = [
  { family: 'ipmi', suffix: 'ipmi_address_api' },
  { family: 'private', suffix: 'private_address_api' },
  { family: 'public', suffix: 'public_address' },
];

export const ICMP_METRIC_NAMES: ReadonlyArray<string> = ICMP_FAMILIES.flatMap((fam) =>
  ['status', 'loss', 'response_time'].map((kind) => `icmp_${kind}_${fam.suffix}`),
);

// Derived from ALL_MEASUREMENTS so the template can't drift; per-GPU tag is `gpu`, as the exporter emits it.
export const GPU_MEASUREMENTS: ReadonlyArray<string> = ALL_MEASUREMENTS.filter((m) => m.startsWith('gpu_'));
// psu_total_* and the IPMI chassis-status flags carry no per-component dimension. drive_fault
// especially: it is one whole-chassis field, so its drive_ prefix must not earn a per-drive tag.
const CHASSIS_WIDE = (m: string): boolean => m.startsWith('psu_total_') || CHASSIS_STATUS_MEASUREMENTS.includes(m);
function dimensionOf(name: string): string | null {
  if (CHASSIS_WIDE(name)) return null;
  // cpu_temperature_celsius and fan_speed_rpm carry a socket/fan ordinal, not a sensor name —
  // the exporter's own dimension for each (verified against the live series).
  if (name.startsWith('cpu_')) return 'cpu';
  if (name.startsWith('fan_')) return 'fan';
  if (name.startsWith('drive_')) return 'drive';
  if (name.startsWith('nic_')) return 'nic';
  if (name.startsWith('psu_')) return 'psu';
  if (name.startsWith('nvswitch_')) return 'nvswitch';
  return null;
}
export const COMPONENT_MEASUREMENTS: ReadonlyArray<{ name: string; dimension: string }> = ALL_MEASUREMENTS.flatMap(
  (name) => {
    const dimension = dimensionOf(name);
    return dimension === null ? [] : [{ name, dimension }];
  },
);
export const CHASSIS_MEASUREMENTS: ReadonlyArray<string> = ALL_MEASUREMENTS.filter(
  (m) => !m.startsWith('gpu_') && dimensionOf(m) === null && !CHASSIS_WIDE(m),
);
/** Chassis-wide gauges with no dimension label at all. */
export const UNTAGGED_MEASUREMENTS: ReadonlyArray<string> = ALL_MEASUREMENTS.filter(CHASSIS_WIDE);
const SENSOR_MEASUREMENTS: ReadonlyArray<string> = [
  ...ALL_MEASUREMENTS,
  // The info measurements join to <name>_info, which is what the catalog keys on.
  ...INFO_MEASUREMENTS.map((m) => `${m}_info`),
];

export const SERVER_GROUPS = ['chassis_status', 'sensors', 'health', 'inventory'] as const;
export type ServerGroup = (typeof SERVER_GROUPS)[number];

// One populated path per array so every sub-builder emits its measurement names; names are
// count-independent, so one synthetic device yields the full name set per tier.
const GROUP_PROBE_HINTS: VendorHints = {
  baselineChassisId: '1',
  baselineUrlTrailingSlash: false,
  gpuLayout: GpuLayout.NONE,
  gpuCount: 1,
  gpuSlots: [],
  gpuChassisIds: [],
  nvswitchChassisIds: ['1'],
  gpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/GPU1'],
  gpuTempSensorPaths: ['/redfish/v1/Chassis/1/Sensors/GPU1_Temp'],
  cpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/CPU1'],
  drivePaths: ['/redfish/v1/Systems/1/Storage/C/Drives/D1'],
  nicPaths: ['/redfish/v1/Systems/1/EthernetInterfaces/N1'],
};

// measurement -> tier, from buildGroupedScrapePlan so the render partition can't drift from the
// probe grouping. Chassis-status flags come from the IPMI reader (no probe), so pinned here.
function buildMeasurementGroupMap(): ReadonlyMap<string, ServerGroup> {
  const map = new Map<string, ServerGroup>();
  for (const name of CHASSIS_STATUS_MEASUREMENTS) map.set(name, 'chassis_status');
  const grouped = buildGroupedScrapePlan(GROUP_PROBE_HINTS);
  for (const tier of ['sensors', 'health', 'inventory'] as const) {
    for (const probe of grouped[tier]) {
      for (const extract of probe.extracts) {
        if (!map.has(extract.measurement)) map.set(extract.measurement, tier);
      }
    }
  }
  return map;
}
const MEASUREMENT_GROUP = buildMeasurementGroupMap();
export function groupOfMeasurement(name: string): ServerGroup {
  return MEASUREMENT_GROUP.get(name) ?? 'sensors';
}

// Derived from buildCduScrapePlan() so a new CDU probe can't be silently dropped from the template.
const CDU_MEASUREMENTS = cduMeasurements();

function pduProfileFor(device: OwnedDevice) {
  return device.pdu_profile != null ? (PDU_PROFILES[device.pdu_profile] ?? null) : null;
}

// Deduplicated to once per (vendor, table): processors are global to the config, so rendering
// per device would emit identical blocks.
export function rowLabelProcessors(devices: Iterable<OwnedDevice>): RowLabelProcessor[] {
  const seen = new Map<string, RowLabelProcessor>();
  for (const device of devices) {
    const profile = pduProfileFor(device);
    if (profile === null) continue;
    for (const table of profile.tables) {
      if (table.row_label === undefined) continue;
      const dimension = DIMENSION_BY_TABLE[table.name];
      if (dimension === undefined) continue;
      seen.set(`${profile.vendor} ${table.name}`, {
        vendor: profile.vendor,
        measurement: table.name,
        dimension,
        pattern: table.row_label.pattern,
        replacement: table.row_label.replacement,
      });
    }
  }
  return [...seen].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, rule]) => rule);
}

// Scoped to what this config emits (embedded in the starlark; unused entries bloat owned.conf). The
// starlark falls back measurement_field -> measurement for both SNMP tables and device-sensors.
export function staticLabelMap(devices: Iterable<OwnedDevice>): Record<string, Record<string, string>> {
  const list = [...devices];
  const wanted = new Map<string, Readonly<Record<string, string>>>();
  const want = (name: string): void => {
    const labels = STATIC_LABELS[name];
    // Merge order (last wins): RESOLVED_LABELS → STATIC_LABELS → CORRECTED_LABELS.
    // CORRECTED_LABELS also patches catalog-absent measurements (e.g. bmc_board_temperature_celsius).
    const resolved = RESOLVED_LABELS[name];
    const corrected = CORRECTED_LABELS[name];
    if (labels === undefined && corrected === undefined) return;
    wanted.set(name, { ...resolved, ...labels, ...corrected });
  };

  if (list.length > 0) {
    for (const name of ICMP_METRIC_NAMES) want(name);
    for (const name of SENSOR_MEASUREMENTS) want(name);
  }
  for (const device of list) {
    const profile = pduProfileFor(device);
    if (profile === null) continue;
    for (const field of profile.fields) want(`pdu_${field.name}`);
    for (const table of profile.tables) {
      for (const tf of table.fields) {
        if (tf.is_tag === true) continue;
        want(`${table.name}_${tf.name}`);
      }
    }
  }
  const out: Record<string, Record<string, string>> = {};
  for (const [key, labels] of [...wanted].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    out[key] = { ...labels };
  }
  return out;
}

/** Measurements the static-label processor must be scoped to (namepass). */
export function staticLabelMeasurements(devices: Iterable<OwnedDevice>): string[] {
  const list = [...devices];
  const names = new Set<string>();
  if (list.length > 0) {
    names.add('icmp');
    for (const name of ALL_MEASUREMENTS) names.add(name);
    // namepass matches the MEASUREMENT, which for info points omits the _info suffix.
    for (const name of INFO_MEASUREMENTS) names.add(name);
  }
  for (const device of list) {
    const profile = pduProfileFor(device);
    if (profile === null) continue;
    if (profile.fields.length > 0) names.add('pdu');
    for (const table of profile.tables) names.add(table.name);
  }
  return [...names].sort();
}

/** The exporter's `hostname`/`instance` value: a bare device id, except PDUs are `PDU-`-prefixed. */
export function exporterIdentity(kind: string, deviceId: string): string {
  return kind === KIND_PDU ? `PDU-${deviceId}` : deviceId;
}

export interface OwnedDevice {
  device_id: string;
  kind?: string;
  pdu_profile?: string | null;
  bmc_ip?: string | null;
  // ICMP families the device has an address for; undefined renders all (a family the device
  // lacks would otherwise emit a probe the bridge answers with 400 every scrape).
  address_families?: readonly string[];
  // family -> IP the bridge resolved, so telegraf can ping the device directly (native inputs.ping).
  icmp_addresses?: Record<string, string>;
  // Throttle tier from the bridge's live OOB outcomes; drives which groups render + their cadence.
  monitoring_tier?: MonitoringTier;
}

export type MonitoringTier = 'full' | 'degraded' | 'unauthorized' | 'suspended';

export type RenderGroup = 'icmp' | ServerGroup | 'pdu_snmp';

export interface RenderConfig {
  // /ping (ICMP) target — stays the bridge, which resolves the address + pings.
  bridge_api_url: string;
  // /device/sensors target — the manager itself. Defaults to bridge_api_url when unset.
  sensors_base_url?: string;
  poll_interval?: string;
  timeout?: string;
  // Per-tier scrape cadence; any tier absent falls back to poll_interval.
  intervals?: Partial<Record<RenderGroup, string>>;
}

const DEFAULT_POLL_INTERVAL = '30s';
const DEFAULT_TIMEOUT = '10s';

interface CachedRenderer {
  env: nunjucks.Environment;
  template: string;
}

let cached: CachedRenderer | null = null;

function getRenderer(): CachedRenderer {
  if (cached !== null) return cached;
  const templatePath = join(resolveAssetsDir(), 'telegraf', TEMPLATE_NAME);
  // nunjucks trimBlocks doesn't strip the newline after `{# … #}` — pre-strip comment blocks or they leak blank lines into the output.
  const raw = readFileSync(templatePath, 'utf-8');
  const template = raw.replace(/\{#[\s\S]*?#\}\n?/g, '');
  const env = new nunjucks.Environment(null, {
    autoescape: false,
    trimBlocks: true,
    lstripBlocks: true,
    throwOnUndefined: true,
  });
  env.addFilter('jsonstr', jsonstr);
  env.addFilter('tomlstr', tomlstr);
  env.addGlobal('exporter_identity', exporterIdentity);
  cached = { env, template };
  return cached;
}

export function resetTelegrafRendererForTests(): void {
  cached = null;
}

export function renderOwnedDevicesConf(devices: Iterable<OwnedDevice>, config: RenderConfig): string {
  const poll = config.poll_interval ?? DEFAULT_POLL_INTERVAL;
  const intervalOf = (group: RenderGroup): string => config.intervals?.[group] ?? poll;
  const renderConfig = {
    bridge_api_url: config.bridge_api_url,
    sensors_base_url: config.sensors_base_url ?? config.bridge_api_url,
    poll_interval: poll,
    timeout: config.timeout ?? DEFAULT_TIMEOUT,
  };
  const infoPairs = INFO_MEASUREMENTS.map((name) => ({ name, dimension: dimensionOf(name) ?? 'gpu' }));
  const baseServerGroups = SERVER_GROUPS.map((name) => ({
    name,
    interval: intervalOf(name),
    chassis: CHASSIS_MEASUREMENTS.filter((m) => groupOfMeasurement(m) === name),
    gpu: GPU_MEASUREMENTS.filter((m) => groupOfMeasurement(m) === name),
    untagged: UNTAGGED_MEASUREMENTS.filter((m) => groupOfMeasurement(m) === name),
    component: COMPONENT_MEASUREMENTS.filter((c) => groupOfMeasurement(c.name) === name),
    info: infoPairs.filter((i) => groupOfMeasurement(i.name) === name),
  }));

  const sorted = [...devices]
    .sort((a, b) => (a.device_id < b.device_id ? -1 : a.device_id > b.device_id ? 1 : 0))
    .map((device) => {
      const families = device.address_families;
      const familyEntries =
        families === undefined ? ICMP_FAMILIES : ICMP_FAMILIES.filter((fam) => families.includes(fam.family));
      return {
        ...device,
        // Passed through only for the PDU SNMP block (telegraf polls SNMP natively, so its suspend gate
        // can't move to collect time); server tier enforcement now lives in DeviceSensorsService.
        monitoring_tier: device.monitoring_tier ?? 'full',
        // Native ping needs a concrete address, so drop any family the bridge didn't resolve an IP for.
        icmp_families: familyEntries
          .map((fam) => ({ ...fam, ip: device.icmp_addresses?.[fam.family] }))
          .filter((fam): fam is { family: string; suffix: string; ip: string } => typeof fam.ip === 'string'),
        server_groups: baseServerGroups,
      };
    });
  const pduProfiles = {
    get: (key: string | null | undefined): unknown => (key != null ? (PDU_PROFILES[key] ?? null) : null),
  };

  const { env, template } = getRenderer();
  const rendered = env.renderString(template, {
    devices: sorted,
    config: renderConfig,
    intervals: { icmp: intervalOf('icmp'), pdu_snmp: intervalOf('pdu_snmp'), cdu: intervalOf('sensors') },
    cdu_measurements: CDU_MEASUREMENTS,
    pdu_profiles: pduProfiles,
    row_label_processors: rowLabelProcessors(sorted),
    // A list, not the map: `{}` is truthy in JS, so an object gives the template no
    // usable emptiness check and the starlark block would render with no entries.
    static_labels: Object.entries(staticLabelMap(sorted)).map(([name, labels]) => ({
      name,
      pairs: Object.entries(labels).map(([label, value]) => ({ label, value })),
    })),
    static_label_measurements: staticLabelMeasurements(sorted),
  });

  return rendered;
}

// TOML basic strings share JSON's escape set; reuse jsonstr's body without its wrapping quotes so
// the template's own `"..."` delimiters stay in place. Guards device_id/hostname holding `"` or `\`.
export function tomlstr(value: string): string {
  return jsonstr(value).slice(1, -1);
}

export function jsonstr(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return out + '"';
}
