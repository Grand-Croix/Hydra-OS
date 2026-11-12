import type { SwitchNos } from '@repo/monitoring-common';

import { deviceTypeStrings } from './device-type-strings';

// mirrors DCC's detect_nos: dell runs sonic, the nvidia q3400 and sn3800 run nvos, other nvidia/mellanox
// run cumulus; anything else (intellinet, tp-link, unknown) has no snmp profile
export function classifySwitchNos(deviceData: unknown): SwitchNos | null {
  const haystack = deviceTypeStrings(deviceData).join(' ');
  if (haystack.includes('dell')) return 'sonic';
  if (!haystack.includes('nvidia') && !haystack.includes('mellanox')) return null;
  return haystack.includes('q3400') || haystack.includes('sn3800') ? 'nvos' : 'cumulus';
}
