import type { PluginRouteProps } from '@hydrahost/plugin-sdk';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { unwrapErrorMessage } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import type { ZoneRow } from '../schemas';
import { apiClient, STATUS_QUERY_KEY, tsr, ZONES_QUERY_KEY } from './client';
import { CredentialDialog, type RevealedCredential } from './credential-dialog';
import { StatusCard } from './status-card';
import { ZonesTable } from './zones-table';

export function RediscloudZoneAclPage({ pluginId }: PluginRouteProps) {
  useDocumentTitle('RedisCloud Zone ACLs');
  const queryClient = useQueryClient();

  const [revealed, setRevealed] = useState<RevealedCredential | null>(null);
  const [revealingZoneId, setRevealingZoneId] = useState<string | null>(null);

  const statusQuery = tsr.rediscloudZoneAclStatus.useQuery({
    queryKey: STATUS_QUERY_KEY,
    refetchInterval: (query) =>
      query.state.data?.status === 200 && query.state.data.body.running !== null ? 5_000 : 30_000,
  });
  const status = statusQuery.data?.status === 200 ? statusQuery.data.body : null;
  const running = status?.running ?? null;

  const zonesQuery = tsr.rediscloudZoneAclZones.useQuery({ queryKey: ZONES_QUERY_KEY });
  const zones = useMemo<ZoneRow[]>(
    () => (zonesQuery.data?.status === 200 ? zonesQuery.data.body.zones : []),
    [zonesQuery.data],
  );
  const zonesError = zonesQuery.isError ? unwrapErrorMessage(zonesQuery.error) : null;
  const zoneNames = useMemo(() => new Map(zones.map((zone) => [zone.zoneId, zone.zoneName])), [zones]);

  // A zone's ledger row and last error change only when a run finishes, so refetch the zones when the
  // last run's finish time moves; that also catches a run that started and finished between two polls.
  const lastFinishedAt = status ? (status.lastRun?.finishedAt ?? null) : undefined;
  const seenFinishedAt = useRef(lastFinishedAt);
  useEffect(() => {
    if (lastFinishedAt === undefined) return;
    const seen = seenFinishedAt.current;
    seenFinishedAt.current = lastFinishedAt;
    if (seen !== undefined && seen !== lastFinishedAt) {
      void queryClient.invalidateQueries({ queryKey: ZONES_QUERY_KEY });
    }
  }, [lastFinishedAt, queryClient]);

  const reveal = async (zone: ZoneRow) => {
    setRevealingZoneId(zone.zoneId);
    try {
      const res = await apiClient.rediscloudZoneAclCredential({ params: { zoneId: zone.zoneId } });
      if (res.status === 200) {
        setRevealed({ zoneName: zone.zoneName, credential: res.body });
      } else {
        toast.error(unwrapErrorMessage(res));
      }
    } catch (error) {
      toast.error(unwrapErrorMessage(error));
    } finally {
      setRevealingZoneId(null);
    }
  };

  const reconcile = tsr.rediscloudZoneAclReconcile.useMutation({
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: STATUS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ZONES_QUERY_KEY }),
      ]),
    meta: { errorMessage: 'Could not reconcile RedisCloud zone ACLs.' },
  });
  // Returning the status refetch keeps the provision pending until `running` shows its run, so `busy`
  // never drops in between.
  const provision = tsr.rediscloudZoneAclProvision.useMutation({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: STATUS_QUERY_KEY }),
  });

  // Only the UI keeps a background run and the synchronous all-zones reconcile from racing the
  // same RedisCloud ACLs: the reconcile route takes no run-service lock.
  const busy = running !== null || reconcile.isPending || provision.isPending;

  return (
    <div className="space-y-6 p-6">
      <div className="space-y-1">
        <div className="text-muted-foreground text-xs tracking-wide uppercase">plugin · {pluginId}</div>
        <h1 className="text-2xl font-semibold tracking-tight">RedisCloud Zone ACLs</h1>
        <p className="text-muted-foreground text-sm">
          Per-zone RedisCloud ACL users for zone controller spokes, and the credentials zone controllers read as zone
          secrets.
        </p>
      </div>

      <StatusCard
        status={status}
        statusPending={statusQuery.isPending}
        zoneNames={zoneNames}
        busy={busy}
        reconcile={reconcile}
      />

      <ZonesTable
        zones={zones}
        zonesPending={zonesQuery.isPending}
        zonesError={zonesError}
        busy={busy}
        onProvision={(zone) => provision.mutate({ params: { zoneId: zone.zoneId }, body: {} })}
        onReveal={(zone) => void reveal(zone)}
        revealingZoneId={revealingZoneId}
      />

      <CredentialDialog revealed={revealed} onClose={() => setRevealed(null)} />
    </div>
  );
}
