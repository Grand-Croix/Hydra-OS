import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, Link } from '@tanstack/react-router';
import { Crown, Radio, Shield } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { ZoneBridge, ZoneDhcpPrefixSummary, ZoneVrrpPrefixSummary } from '@repo/api-client';

import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Switch } from '@repo/ui/components/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/network')({
  staticData: { breadcrumb: 'Network' },
  component: ZoneNetworkPage,
});

function ZoneNetworkPage() {
  const { id: zoneId, bridges } = getRouteApi('/_app/dcim/zones/$zoneId').useLoaderData();

  return (
    <div className="space-y-4">
      <DhcpCard zoneId={zoneId} />
      <VrrpCard zoneId={zoneId} bridges={bridges} />
    </div>
  );
}

const DHCP_QUERY_KEY = (zoneId: string) => ['zone', zoneId, 'dhcp-prefixes'];

function DhcpCard({ zoneId }: { zoneId: string }) {
  const { data, isPending, isError } = tsr.getZoneDhcpPrefixes.useQuery({
    queryKey: DHCP_QUERY_KEY(zoneId),
    queryData: { params: { zoneId } },
  });

  // Distinguish a genuine load failure from an empty result — otherwise a fetch error or non-200
  // renders the misleading "no prefixes" empty state instead of surfacing the error.
  const isLoadError = isError || (data !== undefined && data.status !== 200);
  const prefixes: ZoneDhcpPrefixSummary[] = data?.status === 200 ? data.body : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Radio className="h-5 w-5" />
          DHCP
        </CardTitle>
        <CardDescription>
          Prefixes eligible for DHCP serving in this zone. Enable a prefix to start serving DHCP on it.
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
          <p className="text-destructive text-sm">Failed to load DHCP prefixes. Try refreshing the page.</p>
        ) : prefixes.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No prefixes assigned to this zone. Assign a prefix via IPAM to enable DHCP.
          </p>
        ) : (
          <div className="divide-border-dim divide-y">
            {prefixes.map((prefix) => (
              <DhcpPrefixRow key={prefix.prefixId} prefix={prefix} zoneId={zoneId} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DhcpPrefixRow({ prefix, zoneId }: { prefix: ZoneDhcpPrefixSummary; zoneId: string }) {
  const queryClient = useQueryClient();
  const isEnabled = prefix.dhcpMode === 'AUTHORITATIVE' || prefix.dhcpMode === 'PROXY';

  const updateMutation = tsr.updatePrefixDhcpConfig.useMutation({ meta: { silent: true } });
  // Covers the whole read-modify-write, including the initial GET — updateMutation.isPending only
  // covers the PUT, so without this a second click during the GET would fire a duplicate toggle.
  const [isToggling, setIsToggling] = useState(false);

  const handleToggle = async (checked: boolean) => {
    setIsToggling(true);
    try {
      // Read-modify-write: fetch the full config, flip dhcpMode, write it back
      const configRes = await tsr.getPrefixDhcpConfig.query({
        params: { id: prefix.prefixId },
      });
      if (configRes.status !== 200) {
        toast.error('Failed to read DHCP config for this prefix.');
        return;
      }
      const config = configRes.body;
      // Enable defaults to AUTHORITATIVE, but never clobber an existing PROXY config (a stale summary
      // can show the switch off while the stored mode is PROXY) — PROXY is only set/cleared in the detail view.
      const newMode = checked ? (config.dhcpMode === 'PROXY' ? 'PROXY' : 'AUTHORITATIVE') : 'OFF';
      await updateMutation.mutateAsync({
        params: { id: prefix.prefixId },
        body: {
          dhcpMode: newMode,
          dhcpLeaseTtlSeconds: config.dhcpLeaseTtlSeconds,
          ipxeBuildTarget: config.ipxeBuildTarget,
          dhcpOptions: config.dhcpOptions,
          dhcpProxyAllowedMacs: config.dhcpProxyAllowedMacs,
          dhcpProxyPeerAuthoritative: config.dhcpProxyPeerAuthoritative,
          dhcpRelayAgentIp: config.dhcpRelayAgentIp,
        },
      });
      await queryClient.invalidateQueries({ queryKey: DHCP_QUERY_KEY(zoneId) });
      // Also refresh the prefix's own DHCP config query so the detail page (if cached) doesn't show a
      // stale mode/switch after a toggle here.
      await queryClient.invalidateQueries({ queryKey: ['prefix', prefix.prefixId, 'dhcp-config'] });
      toast.success(`DHCP ${checked ? 'enabled' : 'disabled'} for ${prefix.cidr}`);
    } catch {
      toast.error('Failed to update DHCP mode.');
    } finally {
      setIsToggling(false);
    }
  };

  return (
    <div className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <Link
          to="/dcim/zones/$zoneId/dhcp/$prefixId"
          params={{ zoneId, prefixId: prefix.prefixId }}
          className="font-mono text-sm hover:underline"
        >
          {prefix.cidr}
        </Link>
        {prefix.role && (
          <Badge variant="outline" className="text-xs">
            {prefix.role}
          </Badge>
        )}
        {prefix.dhcpMode && prefix.dhcpMode !== 'OFF' && (
          <Badge variant="secondary" className="text-xs">
            {prefix.dhcpMode}
          </Badge>
        )}
      </div>
      {prefix.dhcpEligible || isEnabled ? (
        // A stranded ON-but-ineligible prefix stays interactive so it can be turned OFF; once off it
        // drops to the disabled state below and can't be re-enabled while ineligible.
        <Switch checked={isEnabled} disabled={isToggling} onCheckedChange={(checked) => void handleToggle(checked)} />
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Switch checked={false} disabled />
            </span>
          </TooltipTrigger>
          <TooltipContent>DHCP needs a zoned, IPv4, non-NAT prefix</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

export const VRRP_QUERY_KEY = (zoneId: string) => ['zone', zoneId, 'vrrp-prefixes'];

function VrrpCard({ zoneId, bridges }: { zoneId: string; bridges: ZoneBridge[] }) {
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
          Prefixes with VRRP floating IPs in this zone. Each VIP is advertised to the zone bridges for leader-elected
          failover.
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
              <VrrpPrefixRow key={prefix.prefixId} prefix={prefix} bridges={bridges} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function VrrpPrefixRow({ prefix, bridges }: { prefix: ZoneVrrpPrefixSummary; bridges: ZoneBridge[] }) {
  const bridgeEntries = Object.entries(prefix.ifaceByBridge);
  const leaderBridge = bridges.find((b) => b.is_leader && b.online);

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
        {bridgeEntries.length > 0 ? (
          bridgeEntries.map(([bridge, iface]) => {
            const isHolder = !!prefix.vip && leaderBridge?.name === bridge;
            return (
              <span
                key={bridge}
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
                {bridge}: {iface}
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
