import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import type { DhcpLease } from '@repo/api-client';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { unwrapErrorMessage } from '@repo/utils';

import { dhcpKeys, useDhcpApi } from './dhcp-api';

export function DerivedServingCard({ prefixId }: { prefixId: string }) {
  const api = useDhcpApi();
  const {
    data: serving,
    isPending,
    isError,
  } = useQuery({
    queryKey: dhcpKeys.serving(prefixId),
    queryFn: () => api.serving(prefixId),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Derived Serving Info</CardTitle>
        <CardDescription>
          Read-only values derived by the zone controller from zone topology. These cannot be edited directly.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : isError ? (
          <p className="text-destructive text-sm">Failed to load serving info.</p>
        ) : (
          <>
            <SummaryRow label="Next server (TFTP)" nullFallback="--">
              {serving.nextServer ? <span className="font-mono">{serving.nextServer}</span> : null}
            </SummaryRow>
            <SummaryRow label="DNS servers" nullFallback="--">
              {serving.dnsServers.length > 0 ? (
                <span className="font-mono">{serving.dnsServers.join(', ')}</span>
              ) : null}
            </SummaryRow>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function IpRangesCard({ prefixId }: { prefixId: string }) {
  const api = useDhcpApi();
  const {
    data: ranges,
    isPending,
    isError,
  } = useQuery({
    queryKey: dhcpKeys.ipRanges(prefixId),
    queryFn: () => api.ipRanges(prefixId),
  });
  const ipamHref = api.hrefs.prefixIpam(prefixId);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div className="space-y-1">
          <CardTitle>IP Ranges</CardTitle>
          <CardDescription>Address ranges within this prefix used for DHCP allocation.</CardDescription>
        </div>
        {ipamHref !== null && (
          <Link to={ipamHref} className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm">
            Manage in IPAM
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        )}
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : isError ? (
          <p className="text-destructive text-sm">Failed to load IP ranges.</p>
        ) : ranges.length === 0 ? (
          <p className="text-muted-foreground text-sm">No IP ranges defined for this prefix.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Purpose</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranges.map((range) => (
                <TableRow key={range.id}>
                  <TableCell className="font-mono">{range.start}</TableCell>
                  <TableCell className="font-mono">{range.end}</TableCell>
                  <TableCell>
                    <Badge variant={range.status === 'ACTIVE' ? 'default' : 'outline'}>{range.status}</Badge>
                  </TableCell>
                  <TableCell>{range.purpose ?? <span className="text-muted-foreground">--</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function ReservationsCard({ prefixId }: { prefixId: string }) {
  const api = useDhcpApi();
  const {
    data: reservations,
    isPending,
    isError,
  } = useQuery({
    queryKey: dhcpKeys.reservations(prefixId),
    queryFn: () => api.reservations(prefixId),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reservations</CardTitle>
        <CardDescription>Static DHCP reservations derived from device interface addresses.</CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : isError ? (
          <p className="text-destructive text-sm">Failed to load reservations.</p>
        ) : reservations.length === 0 ? (
          <p className="text-muted-foreground text-sm">No DHCP reservations for this prefix.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>MAC</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>Hostname</TableHead>
                <TableHead>iPXE Target</TableHead>
                <TableHead>Links</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reservations.map((r) => {
                const deviceHref = api.hrefs.device(r.deviceId);
                const interfaceHref = api.hrefs.interface(r.interfaceId);
                return (
                  <TableRow key={r.mac}>
                    <TableCell className="font-mono">{r.mac}</TableCell>
                    <TableCell className="font-mono">{r.ip}</TableCell>
                    <TableCell>{r.hostname ?? <span className="text-muted-foreground">--</span>}</TableCell>
                    <TableCell>{r.ipxeBuildTarget ?? <span className="text-muted-foreground">--</span>}</TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        {deviceHref !== null && (
                          <Link
                            to={deviceHref}
                            className="text-muted-foreground hover:text-foreground text-xs underline"
                          >
                            Device
                          </Link>
                        )}
                        {interfaceHref !== null && (
                          <Link
                            to={interfaceHref}
                            className="text-muted-foreground hover:text-foreground text-xs underline"
                          >
                            Interface
                          </Link>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** Format an epoch-seconds expiry as a short relative string (leases are short-lived). */
export function formatExpiry(expiresAtSeconds: number, nowSeconds: number): string {
  const deltaSec = Math.round(expiresAtSeconds - nowSeconds);
  if (deltaSec <= 0) return 'expired';
  if (deltaSec < 60) return `in ${deltaSec}s`;
  if (deltaSec < 3600) return `in ${Math.round(deltaSec / 60)}m`;
  return `in ${Math.round(deltaSec / 3600)}h`;
}

/** Ticks once per second so relative-time strings stay fresh between data refetches. */
function useClockSeconds(): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 1_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function PrefixDhcpLeasesCard({
  prefixId,
  zoneId,
  canEdit,
}: {
  prefixId: string;
  zoneId: string;
  canEdit: boolean;
}) {
  const api = useDhcpApi();
  const nowSeconds = useClockSeconds();
  const [revoking, setRevoking] = useState<DhcpLease | null>(null);
  const revokeLease = api.revokeLease?.bind(api);
  const showRevoke = canEdit && revokeLease !== undefined;

  const {
    data: leases,
    isPending,
    isError,
  } = useQuery({
    queryKey: dhcpKeys.leases(prefixId),
    queryFn: () => api.leases(prefixId),
    // Leases are live zone controller state and expire on a ~10-minute TTL; keep the view fresh.
    refetchInterval: 30_000,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>DHCP Leases</CardTitle>
        <CardDescription>
          Active leases the zone controller currently holds for addresses in this prefix.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : isError ? (
          <p className="text-destructive text-sm">Couldn&apos;t load DHCP leases. Refresh to retry.</p>
        ) : leases.length === 0 ? (
          <p className="text-muted-foreground text-sm">No active DHCP leases.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>IP</TableHead>
                <TableHead>MAC</TableHead>
                <TableHead>Hostname</TableHead>
                <TableHead>Expires</TableHead>
                {showRevoke && <TableHead className="w-px" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {leases.map((lease) => (
                <TableRow key={`${lease.ip}-${lease.mac}`}>
                  <TableCell className="font-mono">{lease.ip}</TableCell>
                  <TableCell className="font-mono">{lease.mac}</TableCell>
                  <TableCell>{lease.hostname ?? <span className="text-muted-foreground">--</span>}</TableCell>
                  <TableCell title={new Date(lease.expiresAt * 1000).toLocaleString()}>
                    {formatExpiry(lease.expiresAt, nowSeconds)}
                  </TableCell>
                  {showRevoke && (
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Revoke lease ${lease.ip}`}
                        onClick={() => setRevoking(lease)}
                      >
                        Revoke
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {revoking !== null && revokeLease !== undefined && (
        <RevokeLeaseDialog
          prefixId={prefixId}
          lease={revoking}
          revoke={(ip) => revokeLease(zoneId, ip)}
          onClose={() => setRevoking(null)}
        />
      )}
    </Card>
  );
}

function RevokeLeaseDialog({
  prefixId,
  lease,
  revoke: revokeLease,
  onClose,
}: {
  prefixId: string;
  lease: DhcpLease;
  revoke: (ip: string) => Promise<DhcpLease>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const { mutateAsync: revoke, isPending } = useMutation({
    mutationFn: revokeLease,
    meta: { silent: true },
  });

  const handleRevoke = async () => {
    setError(undefined);
    try {
      await revoke(lease.ip);
    } catch (revokeError) {
      setError(unwrapErrorMessage(revokeError, 'Failed to revoke lease'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: dhcpKeys.leases(prefixId) });
    toast.success(`Lease on ${lease.ip} revoked`);
    onClose();
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke DHCP lease</AlertDialogTitle>
          <AlertDialogDescription>
            Revoke the lease on <strong>{lease.ip}</strong> held by <span className="font-mono">{lease.mac}</span>? The
            zone controller releases it on its next reconcile, and a client that requests the address again is allocated
            afresh.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-destructive text-sm">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={isPending} onClick={handleRevoke}>
            Revoke
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
