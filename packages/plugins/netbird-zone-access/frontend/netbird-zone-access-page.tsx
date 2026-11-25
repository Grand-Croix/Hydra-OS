import type { PluginRouteProps } from '@hydrahost/plugin-sdk';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { FormSelect } from '@repo/ui/form/form-select';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';

import type { GrantRow, NetbirdZoneSummary } from '../schemas';
import { client } from './api';
import { responseError, thrownError } from './messages';
import { ReconcileAllCard } from './reconcile-all-card';
import { RequestGrantForm } from './request-grant-form';
import { ZoneTopologyCard } from './zone-topology-card';

export function isActiveGrant(grant: GrantRow): boolean {
  return grant.revokedAt === null && new Date(grant.expiresAt).getTime() > Date.now();
}

export function zoneOptionLabel(zone: NetbirdZoneSummary): string {
  const owner = zone.organizationName ?? 'no organization';
  const label = `${zone.name} · ${owner} · ${zone.id}`;
  return zone.deletedAt === null ? label : `${label} · deleted`;
}

export function NetbirdZoneAccessPage({ pluginId, organizationId }: PluginRouteProps) {
  const [zones, setZones] = useState<NetbirdZoneSummary[] | null>(null);
  const [zonesError, setZonesError] = useState<string | null>(null);
  const [grants, setGrants] = useState<GrantRow[] | null>(null);
  const [grantsError, setGrantsError] = useState<string | null>(null);
  const [loadingGrants, setLoadingGrants] = useState(false);
  const [revision, setRevision] = useState(0);
  const zoneForm = useForm<{ zoneId: string }>({ defaultValues: { zoneId: '' } });
  const zoneId = zoneForm.watch('zoneId');

  const loadZones = useCallback(() => {
    let cancelled = false;
    client
      .netbirdListZones()
      .then((res) => {
        if (cancelled) return;
        if (res.status === 200) {
          setZones(res.body);
          setZonesError(null);
        } else {
          setZonesError(responseError(res));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setZonesError(thrownError(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadGrants = useCallback(() => {
    let cancelled = false;
    setLoadingGrants(true);
    client
      .netbirdListGrants({ query: {} })
      .then((res) => {
        if (cancelled) return;
        if (res.status === 200) {
          setGrants(res.body.filter(isActiveGrant));
          setGrantsError(null);
        } else {
          setGrantsError(responseError(res));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setGrantsError(thrownError(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingGrants(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setZones(null);
    setZonesError(null);
    return loadZones();
  }, [loadZones, organizationId]);

  useEffect(() => {
    setGrants(null);
    setGrantsError(null);
    return loadGrants();
  }, [loadGrants, organizationId]);

  const zoneOptions = useMemo(
    () => (zones ?? []).map((zone) => ({ label: zoneOptionLabel(zone), value: zone.id })),
    [zones],
  );
  const zoneNames = useMemo(() => new Map((zones ?? []).map((zone) => [zone.id, zone.name])), [zones]);
  const selectedZone = zones?.find((zone) => zone.id === zoneId) ?? null;

  const afterReconcileAll = () => {
    loadZones();
    loadGrants();
    setRevision((value) => value + 1);
  };

  return (
    <div className="space-y-6 p-6">
      <div className="space-y-1">
        <div className="text-muted-foreground text-xs tracking-wide uppercase">plugin · {pluginId}</div>
        <h1 className="text-2xl font-semibold tracking-tight">NetBird Zone Access</h1>
        <p className="text-muted-foreground text-sm">
          Reconcile, plan and inspect the NetBird objects of any zone, and issue just-in-time access grants across every
          zone.
        </p>
      </div>

      <ReconcileAllCard onReconciled={afterReconcileAll} />

      <Card>
        <CardHeader>
          <CardTitle>Zone</CardTitle>
          <CardDescription>Pick the zone to plan, reconcile, inspect or request access to.</CardDescription>
        </CardHeader>
        <CardContent>
          {zonesError ? (
            <p className="text-destructive text-sm">{zonesError}</p>
          ) : (
            <FormSelect
              control={zoneForm.control}
              name="zoneId"
              label="Zone"
              options={zoneOptions}
              placeholder={zones === null ? 'Loading zones…' : 'Select a zone'}
            />
          )}
        </CardContent>
      </Card>

      {selectedZone && <ZoneTopologyCard key={selectedZone.id} zone={selectedZone} revision={revision} />}

      <RequestGrantForm zone={selectedZone?.deletedAt === null ? selectedZone : null} onGranted={loadGrants} />

      <Card>
        <CardHeader className="flex flex-row items-start justify-between">
          <div className="space-y-1">
            <CardTitle>Active grants</CardTitle>
            <CardDescription>
              Grants of every zone that have not been revoked and have not yet expired, whoever requested them.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={loadGrants} disabled={loadingGrants}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {grantsError ? (
            <p className="text-destructive text-sm">{grantsError}</p>
          ) : grants === null ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : grants.length === 0 ? (
            <p className="text-muted-foreground text-sm">No active grants.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Zone</TableHead>
                  <TableHead>Requested by</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Expires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {grants.map((grant) => (
                  <TableRow key={grant.id}>
                    <TableCell>
                      <div>{zoneNames.get(grant.zoneId) ?? 'Unknown zone'}</div>
                      <div className="text-muted-foreground font-mono text-xs">{grant.zoneId}</div>
                    </TableCell>
                    <TableCell>{grant.requestedByEmail ?? grant.requestedBy}</TableCell>
                    <TableCell>{new Date(grant.createdAt).toLocaleString()}</TableCell>
                    <TableCell>{new Date(grant.expiresAt).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
