import type { DcimConsolePortType, DcimPortType } from '@repo/api-client';
import { optionLabel } from './power';

const PORT_TYPES: Record<DcimPortType, string> = {
  RJ45: 'RJ-45',
  FC: 'FC',
  LC: 'LC',
  SC: 'SC',
  ST: 'ST',
  MPO: 'MPO',
  CS: 'CS',
  SN: 'SN',
  OTHER: 'Other',
};

export const PORT_TYPE_OPTIONS = Object.entries(PORT_TYPES).map(([value, label]) => ({ value, label }));

const CONSOLE_PORT_TYPES: Record<DcimConsolePortType, string> = {
  DE9: 'DE-9',
  RJ45: 'RJ-45',
  USB_A: 'USB A',
  USB_C: 'USB C',
  USB_MINI: 'USB Mini',
  USB_MICRO: 'USB Micro',
  OTHER: 'Other',
};

export const CONSOLE_PORT_TYPE_OPTIONS = Object.entries(CONSOLE_PORT_TYPES).map(([value, label]) => ({ value, label }));

export function consolePortTypeLabel(type: DcimConsolePortType | null): string | null {
  return optionLabel(CONSOLE_PORT_TYPE_OPTIONS, type);
}

export function portSpeedLabel(speed: number | null): string | null {
  return speed === null ? null : `${speed.toLocaleString()} bps`;
}
