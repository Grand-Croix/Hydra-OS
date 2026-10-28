import { createFileRoute, Link } from '@tanstack/react-router';
import { Clock, Crown, ExternalLink, MapPin, Network, Plus, Truck } from 'lucide-react';
import { z } from 'zod';

import type { Zone } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { DetailSheetSkeleton } from '@repo/ui/components/detail-sheet-skeleton';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@repo/ui/components/sheet';
import { useDetailSheet } from '@repo/ui/hooks/use-detail-sheet';
import { formatShortDateTime } from '@repo/utils';
import { formatZoneLocation } from '~/components/commission-servers-button';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';

const searchSchema = z.object({
  zoneId: z.string(),
});

export const Route = createFileRoute('/_app/dcim/zones/_list/zone-details')({
  validateSearch: searchSchema,
  component: ZoneDetailsSheet,
});

function ZoneDetailsSheet() {
  const { zoneId } = Route.useSearch();
  const { can } = usePermissions();
  const { open, closeSheet } = useDetailSheet({ to: '/dcim/zones', searchKey: 'zoneId' });

  const { data, isPending } = tsr.getZoneById.useQuery({
    queryKey: ['zone', zoneId],
    queryData: { params: { zoneId } },
  });

  const zone = data?.status === 200 ? data.body : null;

  return (
    <Sheet
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) closeSheet();
      }}
    >
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-[50vw]">
        {isPending ? (
          <DetailSheetSkeleton />
        ) : zone ? (
          <ZoneDetailsContent zone={zone} />
        ) : (
          <div className="flex h-full items-center justify-center">
            <p className="text-muted-foreground">Zone not found.</p>
          </div>
        )}

        <SheetFooter className="mt-6">
          <Button variant="outline" onClick={closeSheet}>
            Close
          </Button>
          {zone && can('device', 'create') && (
            <Button variant="outline" asChild>
              <Link to="/dcim/zones/$zoneId/commission" params={{ zoneId }}>
                <Plus className="mr-2 h-4 w-4" />
                Commission Servers
              </Link>
            </Button>
          )}
          {zone && (
            <Button asChild>
              <Link to="/dcim/zones/$zoneId" params={{ zoneId }}>
                <ExternalLink className="mr-2 h-4 w-4" />
                Open Zone
              </Link>
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ZoneDetailsContent({ zone }: { zone: Zone }) {
  const addr = zone.primaryAddress;

  return (
    <>
      <SheetHeader>
        <SheetTitle className="text-xl">{zone.name}</SheetTitle>
        <SheetDescription render={<div />}>
          <ClickToCopyString value={zone.id} />
        </SheetDescription>
      </SheetHeader>

      <div className="mt-6 space-y-5">
        <DetailSection icon={MapPin} title="Location">
          {addr ? (
            <>
              <SummaryRow label="Address">{addr.formattedAddress}</SummaryRow>
              <SummaryRow label="Region">{formatZoneLocation(zone) || null}</SummaryRow>
              <SummaryRow label="Timezone">{addr.timezone}</SummaryRow>
              <SummaryRow label="Coordinates">
                {addr.latitude != null && addr.longitude != null
                  ? `${addr.latitude.toFixed(4)}, ${addr.longitude.toFixed(4)}`
                  : null}
              </SummaryRow>
            </>
          ) : (
            <p className="text-muted-foreground py-1 text-sm">No address on file.</p>
          )}
        </DetailSection>

        <DetailSection icon={Truck} title="Shipping">
          <p className="py-1 text-sm">{zone.shippingAddress?.formattedAddress || 'Same as primary address'}</p>
        </DetailSection>

        <DetailSection icon={Network} title={`Bridges (${zone.bridges.length})`}>
          {zone.bridges.length === 0 ? (
            <p className="text-muted-foreground py-1 text-sm">No bridges assigned to this zone.</p>
          ) : (
            zone.bridges.map((bridge) => (
              <div key={bridge.id} className="flex items-center justify-between py-1">
                <Link
                  to="/dcim/bridges/$bridgeId"
                  params={{ bridgeId: bridge.id }}
                  className="text-sm font-medium hover:underline"
                >
                  {bridge.name}
                </Link>
                <div className="flex items-center gap-1.5">
                  {bridge.is_leader && (
                    <Badge variant="info" className="gap-1">
                      <Crown className="h-3 w-3" />
                      Leader
                    </Badge>
                  )}
                  <Badge variant={bridge.online ? 'success' : 'destructive'}>
                    {bridge.online ? 'Online' : 'Offline'}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </DetailSection>

        <DetailSection icon={Clock} title="Timestamps">
          <SummaryRow label="Created">{formatShortDateTime(zone.createdAt)}</SummaryRow>
          <SummaryRow label="Updated">{formatShortDateTime(zone.updatedAt)}</SummaryRow>
        </DetailSection>
      </div>
    </>
  );
}
