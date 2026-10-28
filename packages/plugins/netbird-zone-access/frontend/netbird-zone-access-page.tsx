import type { PluginRouteProps } from '@hydrahost/plugin-sdk';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type { GrantRow } from '../schemas';
import { client } from './api';
import { RequestGrantForm } from './request-grant-form';

export function isActiveGrant(grant: GrantRow): boolean {
  return grant.revokedAt === null && new Date(grant.expiresAt).getTime() > Date.now();
}

export function NetbirdZoneAccessPage({ pluginId, organizationId }: PluginRouteProps) {
  const [grants, setGrants] = useState<GrantRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    client
      .netbirdListGrants({ query: {} })
      .then((res) => {
        if (cancelled) return;
        if (res.status === 200) {
          setGrants(res.body.filter(isActiveGrant));
          setError(null);
        } else {
          setError(res.status === 403 ? 'Access required.' : `Request failed (${res.status}).`);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setGrants(null);
    setError(null);
    return load();
  }, [load, organizationId]);

  return (
    <div className="space-y-6 p-6">
      <div className="space-y-1">
        <div className="text-muted-foreground text-xs tracking-wide uppercase">plugin · {pluginId}</div>
        <h1 className="text-2xl font-semibold tracking-tight">NetBird Zone Access</h1>
        <p className="text-muted-foreground text-sm">
          Request temporary NetBird access to a zone and review the grants currently active for you.
        </p>
      </div>

      <RequestGrantForm onGranted={load} />

      <Card>
        <CardHeader className="flex flex-row items-start justify-between">
          <div className="space-y-1">
            <CardTitle>Active grants</CardTitle>
            <CardDescription>Grants that have not been revoked and have not yet expired.</CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-destructive text-sm">{error}</p>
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
                    <TableCell className="font-mono text-xs">{grant.zoneId}</TableCell>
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
