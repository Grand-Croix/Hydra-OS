// One `ipmitool chassis status` call, its stdout parsed into fields, each field a metric.
// Field labels are matched as literals because the exporter's item name IS the label.

import { applyValueMap, type ValueMap } from './value-map';

const BOOL_FAULT_MAP: ValueMap = [
  ['false', 0],
  ['true', 1],
];

// "inactive" first: matching is by substring, and "inactive" contains "active", so the
// broader needle second. Reversing these reports every quiet chassis as intruded.
const ACTIVE_MAP: ValueMap = [
  ['inactive', 0],
  ['active', 1],
];

// Label -> measurement, matched exactly as ipmitool prints it. drive_fault sits here rather than
// with the per-drive Redfish metrics: it is one whole-chassis flag with no drive label.
const CHASSIS_STATUS_FIELDS: ReadonlyArray<readonly [string, string, ValueMap]> = [
  ['Cooling/Fan Fault', 'cooling_fan_fault', BOOL_FAULT_MAP],
  ['Main Power Fault', 'main_power_fault', BOOL_FAULT_MAP],
  ['Power Control Fault', 'power_control_fault', BOOL_FAULT_MAP],
  ['Power Overload', 'power_overload', BOOL_FAULT_MAP],
  ['Drive Fault', 'drive_fault', BOOL_FAULT_MAP],
  ['Chassis Intrusion', 'chassis_intrusion', ACTIVE_MAP],
  ['Power Interlock', 'power_interlock', ACTIVE_MAP],
  ['Front-Panel Lockout', 'front_panel_lockout', ACTIVE_MAP],
];

export const CHASSIS_STATUS_MEASUREMENTS: ReadonlyArray<string> = CHASSIS_STATUS_FIELDS.map(
  ([, measurement]) => measurement,
);

const FIELD_LINE = /^(.+?)\s*:\s*(.*)$/;

/** Splits the output into `Label : value` fields; only the first colon separates. */
export function parseChassisStatus(stdout: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const rawLine of stdout.split('\n')) {
    const line = rawLine.trim();
    if (line === '') continue;
    const match = FIELD_LINE.exec(line);
    if (match === null) continue;
    const [, label, value] = match;
    if (label === undefined || value === undefined) continue;
    fields[label.trim()] = value.trim();
  }
  return fields;
}

// Untagged single-value points. An omitted or unmapped field contributes nothing rather than a
// fabricated 0 — a chassis that never reports intrusion must not read as "no intrusion".
export function chassisStatusPoints(stdout: string): Record<string, Array<Record<string, number>>> {
  const fields = parseChassisStatus(stdout);
  const points: Record<string, Array<Record<string, number>>> = {};
  for (const [label, measurement, valueMap] of CHASSIS_STATUS_FIELDS) {
    const raw = fields[label];
    if (raw === undefined) continue;
    const value = applyValueMap(raw, valueMap);
    if (value === null) continue;
    points[measurement] = [{ value }];
  }
  return points;
}
