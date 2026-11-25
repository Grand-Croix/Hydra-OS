import { createFileRoute, getRouteApi, Link } from '@tanstack/react-router';
import { Crown, Shield } from 'lucide-react';

import type { ZoneController, ZoneVrrpPrefixSummary } from '@repo/api-client';
import { ZoneDhcpCard } from '@repo/domain-ui/dhcp/zone-dhcp-card';

import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { tsr } from '~/lib/api';
import { HubDhcpProvider } from '~/lib/dhcp-api';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/network')({
  staticData: { breadcrumb: 'Network' },
  component: ZoneNetworkPage,
});

function ZoneNetworkPage() {
  // `bridges` is the zone's response field; it carries the zone's zone controllers.
  const { id: zoneId, bridges: zctrls } = getRouteApi('/_app/dcim/zones/$zoneId').useLoaderData();

  return (
    <div className="space-y-4">
      <HubDhcpProvider>
        <ZoneDhcpCard zoneId={zoneId} canEdit />
      </HubDhcpProvider>
      <VrrpCard zoneId={zoneId} zctrls={zctrls} />
    </div>
  );
}

export const VRRP_QUERY_KEY = (zoneId: string) => ['zone', zoneId, 'vrrp-prefixes'];

function VrrpCard({ zoneId, zctrls }: { zoneId: string; zctrls: ZoneController[] }) {
  const { data, isPending, isError } = tsr.getZoneVrrpPrefixes.useQuery({
    queryKey: VRRP_QUERY_KEY(zoneId),
    queryData: { params: { zoneId } },
  });

  const isLoadError = isError || (data !== undefined && data.status !== 200);
  const prefixes: ZoneVrrpPrefixSummary[] = data?.status === 200 ? data.body : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5" />
          VRRP
        </CardTitle>
        <CardDescription>
          Prefixes with VRRP floating IPs in this zone. Each VIP is advertised to the zone's zone controllers for
          leader-elected failover.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : isLoadError ? (
          <p className="text-destructive text-sm">Failed to load VRRP prefixes. Try refreshing the page.</p>
        ) : prefixes.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No prefixes with VRRP floating IPs in this zone. Assign a VIP via the prefix IPAM page.
          </p>
        ) : (
          <div className="divide-border-dim divide-y">
            {prefixes.map((prefix) => (
              <VrrpPrefixRow key={prefix.prefixId} prefix={prefix} zctrls={zctrls} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function VrrpPrefixRow({ prefix, zctrls }: { prefix: ZoneVrrpPrefixSummary; zctrls: ZoneController[] }) {
  // `ifaceByBridge` is the response field: zone controller name to the NIC its VIP binds on.
  const zctrlEntries = Object.entries(prefix.ifaceByBridge);
  const leaderZctrl = zctrls.find((zctrl) => zctrl.is_leader && zctrl.online);

  return (
    <div className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <Link
          to="/ipam/prefixes/$prefixId"
          params={{ prefixId: prefix.prefixId }}
          className="font-mono text-sm hover:underline"
        >
          {prefix.cidr}
        </Link>
        {prefix.role && (
          <Badge variant="outline" className="text-xs">
            {prefix.role}
          </Badge>
        )}
        {prefix.vip ? (
          <Badge variant="secondary" className="text-xs">
            {prefix.vip}
          </Badge>
        ) : (
          <span className="text-muted-foreground text-xs">No VIP</span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {zctrlEntries.length > 0 ? (
          zctrlEntries.map(([zctrl, iface]) => {
            const isHolder = !!prefix.vip && leaderZctrl?.name === zctrl;
            return (
              <span
                key={zctrl}
                className={isHolder ? 'flex items-center gap-1 text-xs font-medium' : 'text-muted-foreground text-xs'}
              >
                {isHolder && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Crown className="h-3 w-3 text-amber-500" />
                    </TooltipTrigger>
                    <TooltipContent>Leader — expected to hold this VIP</TooltipContent>
                  </Tooltip>
                )}
                {zctrl}: {iface}
              </span>
            );
          })
        ) : (
          <span className="text-muted-foreground text-xs">No bindings</span>
        )}
      </div>
    </div>
  );
}
