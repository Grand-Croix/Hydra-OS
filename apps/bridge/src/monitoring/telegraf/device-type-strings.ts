import { isRecord } from '@repo/utils';

// lowercased device-type slug, model and manufacturer, the strings pdu and switch classification match on
export function deviceTypeStrings(deviceData: unknown): string[] {
  if (!isRecord(deviceData)) {
    return [];
  }
  const out: string[] = [];
  const dt = deviceData.device_type;
  if (isRecord(dt)) {
    for (const key of ['slug', 'model'] as const) {
      const val = dt[key];
      if (typeof val === 'string') {
        out.push(val.toLowerCase());
      }
    }
    const manufacturer = dt.manufacturer;
    if (isRecord(manufacturer)) {
      for (const key of ['slug', 'name'] as const) {
        const val = manufacturer[key];
        if (typeof val === 'string') {
          out.push(val.toLowerCase());
        }
      }
    }
  } else if (typeof dt === 'string') {
    out.push(dt.toLowerCase());
  }
  return out;
}
