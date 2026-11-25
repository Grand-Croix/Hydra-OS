import { HeaderFactExternal } from '@repo/ui/components/header-fact';
import { MapPinned } from 'lucide-react';

/** Map box for a zone address: opens OpenStreetMap at the coordinates; nothing without them. */
export function ZoneMapFact({ address }: { address: { latitude: number | null; longitude: number | null } | null }) {
  if (address?.latitude == null || address.longitude == null) return null;
  const { latitude, longitude } = address;
  // No site sits at 0,0 (open ocean); it marks coordinates nobody filled in.
  if (latitude === 0 && longitude === 0) return null;
  return (
    <HeaderFactExternal
      href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`}
      label="Map"
      icon={MapPinned}
    >
      {latitude.toFixed(4)}, {longitude.toFixed(4)}
    </HeaderFactExternal>
  );
}
