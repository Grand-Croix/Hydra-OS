import { createFileRoute, Outlet, useLocation, useMatches } from '@tanstack/react-router';
import { Edit2Icon, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { Zone } from '@repo/api-client';

import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { activeTab, tabHref } from '@repo/domain-ui/hooks/server-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { isRecord } from '@repo/utils';

import { EntityChip } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { ZONE_TABS } from './-zone-tabs';

export class ZoneLoadError extends Error {
  constructor(readonly status: number) {
    super(`Failed to load zone (status ${status})`);
    this.name = 'ZoneLoadError';
  }
}

export function shouldRetryZoneLoad(failureCount: number, error: unknown): boolean {
  if (error instanceof ZoneLoadError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 3;
}

export const Route = createFileRoute('/_app/dcim/zones/$zoneId')({
  staticData: {
    breadcrumb: (data) => {
      const zone = data as Zone | undefined;
      return zone?.name ?? 'Zone';
    },
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['zone', params.zoneId],
      queryFn: async () => {
        const res = await tsr.getZoneById.query({ params: { zoneId: params.zoneId } });
        if (res.status !== 200) throw new ZoneLoadError(res.status);
        return res;
      },
      retry: shouldRetryZoneLoad,
      retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 3000),
    });
    return response.body;
  },
  component: ZoneLayout,
});

function ZoneLayout() {
  const { zoneId } = Route.useParams();
  const hideHeader = useMatches().some((m) => m.staticData?.hideZoneHeader);

  const { data, isPending } = tsr.getZoneById.useQuery({
    queryKey: ['zone', zoneId],
    queryData: { params: { zoneId } },
  });
  const zone = data?.status === 200 ? data.body : undefined;

  useDocumentTitle(zone?.name ?? 'Zone');

  return (
    <div className="space-y-6">
      {hideHeader ? (
        <Outlet />
      ) : isPending ? (
        <>
          <div className="space-y-3">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-96" />
          </div>
          <Skeleton className="h-64 w-full" />
        </>
      ) : !zone ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-muted-foreground">Zone not found.</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <ZoneHeader zone={zone} />
          <Outlet />
        </>
      )}
    </div>
  );
}

function ZoneHeader({ zone }: { zone: Zone }) {
  const { can } = usePermissions();
  const addr = zone.primaryAddress;
  const pathname = useLocation({ select: (location) => location.pathname });
  const basePath = `/dcim/zones/${zone.id}`;
  const telemetry = tsr.getZoneTelemetrySettings.useQuery({
    queryKey: ['zone', zone.id, 'telemetry-settings'],
    queryData: { params: { zoneId: zone.id } },
  });
  // the hub telemetry routes 404 when an edition runs zone telemetry from its admin app
  const hubTelemetryOff = isRecord(telemetry.error) && telemetry.error.status === 404;
  const tabs = hubTelemetryOff ? ZONE_TABS.filter((tab) => tab.segment !== 'telemetry') : ZONE_TABS;
  const active = activeTab(pathname, basePath, tabs);

  return (
    <PageHeader
      title={<TypewriterText text={zone.name} />}
      meta={
        <>
          {zone.region && (
            <span className="flex items-center gap-1">
              <EntityChip kind="region" id={zone.region.id} label={zone.region.name} />›
              <EntityChip kind="zone" id={zone.id} label={zone.name} />
            </span>
          )}
          {zone.colocation && (
            <span className="flex items-center gap-1">
              {zone.colocation.facility && (
                <>
                  <EntityChip kind="facility" id={zone.colocation.facility.id} label={zone.colocation.facility.name} />›
                </>
              )}
              <EntityChip kind="colocation" id={zone.colocation.id} label={zone.colocation.name} />
            </span>
          )}
          <SummaryChip kind="organization" summary={zone.organization} />
          {addr?.timezone && <SiteTime timezone={addr.timezone} />}
          {addr?.latitude != null && addr?.longitude != null && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${addr.latitude}&mlon=${addr.longitude}#map=16/${addr.latitude}/${addr.longitude}`}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              Map: {addr.latitude.toFixed(4)}, {addr.longitude.toFixed(4)}
            </a>
          )}
        </>
      }
      tags={<TagsEditor key={zone.id} objectType="ZONE" objectId={zone.id} />}
      actions={
        <>
          {can('device', 'create') && (
            <ButtonLink size="sm" to="/dcim/zones/$zoneId/commission" params={{ zoneId: zone.id }}>
              <Plus className="mr-2 h-4 w-4" />
              Commission Servers
            </ButtonLink>
          )}
          {can('zone', 'update') && (
            <ButtonLink variant="outline" size="sm" to="/dcim/zones/$zoneId/edit" params={{ zoneId: zone.id }}>
              <Edit2Icon className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
          )}
        </>
      }
    >
      <ResponsiveNavTabs
        tabs={tabs.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
        activeValue={active ? tabHref(basePath, active) : ''}
      />
    </PageHeader>
  );
}

/** Local time at the zone's primary address, refreshed every minute. */
function SiteTime({ timezone }: { timezone: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const time = new Intl.DateTimeFormat(undefined, { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(
    now,
  );
  return (
    <span>
      Site time: {time} ({timezone})
    </span>
  );
}
