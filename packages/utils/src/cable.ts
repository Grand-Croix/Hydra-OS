export function cableLabel(cable: { id: string; label: string | null }): string {
  return cable.label || `#${cable.id.slice(0, 8)}`;
}

/** `CAT6A`, `MMF OM4`, `DAC`, `Power`, `Coax`: acronyms and coded tokens stay upper case, words are capitalized. */
export function cableTypeLabel(type: string | null): string | null {
  if (!type) return null;
  return type
    .split('_')
    .map((token) => (/\d/.test(token) || token.length <= 3 ? token : token[0] + token.slice(1).toLowerCase()))
    .join(' ');
}

const UNIT_SUFFIX: Record<string, string> = { METERS: 'm', CENTIMETERS: 'cm', FEET: 'ft', INCHES: 'in' };

/** `3 m`, `12 ft`; null when the length is unset. */
export function cableLengthLabel(cable: { length: number | null; lengthUnit: string | null }): string | null {
  if (cable.length === null) return null;
  return cable.lengthUnit
    ? `${cable.length} ${UNIT_SUFFIX[cable.lengthUnit] ?? cable.lengthUnit}`
    : String(cable.length);
}

const METERS_PER_UNIT: Record<string, number> = { METERS: 1, CENTIMETERS: 0.01, FEET: 0.3048, INCHES: 0.0254 };
const FEET_PER_METER = 1 / 0.3048;

/** The length in meters; null when the length or its unit is unset, since a bare number has no scale. */
export function cableLengthMeters(cable: { length: number | null; lengthUnit: string | null }): number | null {
  if (cable.length === null || !cable.lengthUnit) return null;
  const factor = METERS_PER_UNIT[cable.lengthUnit];
  return factor === undefined ? null : cable.length * factor;
}

/** `1 m / 3.28 ft`, with `+` on both when some cable on the path has no length; null when no length is known. */
export function pathLengthLabel(totalLengthM: number | null, definitive: boolean): string | null {
  if (totalLengthM === null) return null;
  const plus = definitive ? '' : '+';
  const round = (value: number) => Math.round(value * 100) / 100;
  return `${round(totalLengthM)}${plus} m / ${round(totalLengthM * FEET_PER_METER)}${plus} ft`;
}

export const CABLED_PORT_DELETE_MESSAGE = 'Disconnect the cable before deleting this port';
export const PORT_DELETE_RACE_MESSAGE = 'The port changed while it was being deleted; try again';
export const MAPPED_REAR_PORT_DELETE_MESSAGE = 'Delete the front ports mapped to this rear port before deleting it';

/** URL slug of each cable termination type, as the cable trace route spells it. */
export const CABLE_PORT_SLUGS = {
  INTERFACE: 'interface',
  CONSOLE_PORT: 'console-port',
  CONSOLE_SERVER_PORT: 'console-server-port',
  POWER_PORT: 'power-port',
  POWER_OUTLET: 'power-outlet',
  FRONT_PORT: 'front-port',
  REAR_PORT: 'rear-port',
  CIRCUIT_TERMINATION: 'circuit-termination',
} as const;
export type CablePortType = keyof typeof CABLE_PORT_SLUGS;
export type CablePortSlug = (typeof CABLE_PORT_SLUGS)[CablePortType];

export const CABLE_PORT_TYPE_BY_SLUG = {
  interface: 'INTERFACE',
  'console-port': 'CONSOLE_PORT',
  'console-server-port': 'CONSOLE_SERVER_PORT',
  'power-port': 'POWER_PORT',
  'power-outlet': 'POWER_OUTLET',
  'front-port': 'FRONT_PORT',
  'rear-port': 'REAR_PORT',
  'circuit-termination': 'CIRCUIT_TERMINATION',
} as const satisfies Record<CablePortSlug, CablePortType>;

export function isCablePortSlug(value: string): value is CablePortSlug {
  return Object.keys(CABLE_PORT_TYPE_BY_SLUG).includes(value);
}

/** A side has no termination, or its port no longer resolves. */
export function isOneEnded(cable: { aTermination: unknown; bTermination: unknown }): boolean {
  return !cable.aTermination || !cable.bTermination;
}
