import type { DcimPortType } from '@repo/api-client';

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
