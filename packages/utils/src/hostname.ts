import { slugify } from './slug';

// RFC 1123 label: cloud-init rejects whitespace and mdadm.conf `name=` is whitespace-delimited.
export function toHostname(raw: string): string {
  const label = slugify(raw.trim()).slice(0, 63).replace(/-+$/, '');
  return label && label !== 'localhost' ? label : 'brokkr-host';
}
