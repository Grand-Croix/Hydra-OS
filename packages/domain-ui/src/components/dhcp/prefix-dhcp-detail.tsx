import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { Card, CardContent } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';

import { isNotFoundError } from '../../hooks/api-errors';
import { dhcpKeys, useDhcpApi } from './dhcp-api';
import { DerivedServingCard, IpRangesCard, PrefixDhcpLeasesCard, ReservationsCard } from './prefix-dhcp-cards';
import { PrefixDhcpConfigCard } from './prefix-dhcp-config-card';

// URL zone-ownership guard (security): the prefix must belong to the URL zone, or the page renders a
// DHCP admin view under the wrong zone (cross-zone access); a zoneless prefix never matches.
export function prefixBelongsToZone(prefixZoneId: string | null, urlZoneId: string): boolean {
  return prefixZoneId !== null && prefixZoneId === urlZoneId;
}

// A non-2xx response is thrown into the query's `error`, so a 404 arrives here as an error and must
// fall through to "Prefix not found." instead of the load-failure copy.
export function isPrefixLoadError(error: unknown, isError: boolean): boolean {
  return isError && !isNotFoundError(error);
}

export function PrefixDhcpDetail({
  zoneId,
  prefixId,
  canEdit,
}: {
  zoneId: string;
  prefixId: string;
  canEdit: boolean;
}) {
  const api = useDhcpApi();
  const {
    data: loaded,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: dhcpKeys.prefix(prefixId),
    queryFn: () => api.prefix(prefixId),
  });

  const prefix = loaded !== undefined && prefixBelongsToZone(loaded.zoneId, zoneId) ? loaded : null;
  const zoneHref = api.hrefs.zone(zoneId);

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-64" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (isPrefixLoadError(error, isError)) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-destructive">Failed to load this prefix. Try refreshing the page.</p>
        </CardContent>
      </Card>
    );
  }

  if (!prefix) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-muted-foreground">Prefix not found.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm">
        {zoneHref !== null && (
          <>
            <Link to={zoneHref} className="text-muted-foreground hover:text-foreground">
              Zone
            </Link>
            <span className="text-muted-foreground">/</span>
          </>
        )}
        <span>
          DHCP — <span className="font-mono">{prefix.prefix}</span>
        </span>
      </div>

      <PrefixDhcpConfigCard prefixId={prefixId} canEdit={canEdit} />
      <DerivedServingCard prefixId={prefixId} />
      <IpRangesCard prefixId={prefixId} />

      <div className="grid gap-6 lg:grid-cols-2">
        <ReservationsCard prefixId={prefixId} />
        <PrefixDhcpLeasesCard prefixId={prefixId} zoneId={zoneId} canEdit={canEdit} />
      </div>
    </div>
  );
}
