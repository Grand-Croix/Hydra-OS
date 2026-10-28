import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router';
import { Crown, Warehouse } from 'lucide-react';
import type { ReactNode } from 'react';

import type { BridgeResponse } from '@repo/api-client';
import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { activeTab, tabHref, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { PageHeader } from '@repo/ui/components/page-header';

import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { capitalizeFirstLetter, getBridgeStatusBadgeVariant, getBridgeTypeBadgeVariant } from '@repo/utils';
import { EntityChip } from '~/components/entity-chip';
import { TagsEditor } from '~/components/tags-editor';
import { tsr } from '~/lib/api';

const bridgeQueryKey = (bridgeId: string) => ['bridge', bridgeId] as const;

export const Route = createFileRoute('/_app/dcim/bridges/$bridgeId')({
  staticData: {
    breadcrumb: (data) => (data as BridgeResponse)?.name ?? 'Bridge',
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: bridgeQueryKey(params.bridgeId),
      queryFn: () =>
        tsr.getBridgeById.query({
          params: { bridgeId: params.bridgeId },
        }),
    });

    if (response.status !== 200) {
      throw new Error('Failed to load bridge');
    }

    return response.body;
  },
  component: BridgeLayout,
});

const BRIDGE_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Interfaces', segment: 'interfaces' },
  { name: 'Netplan', segment: 'netplan' },
  { name: 'Metadata', segment: 'metadata' },
];

function BridgeLayout() {
  const bridge = Route.useLoaderData();
  const { bridgeId } = Route.useParams();
  const pathname = useLocation({ select: (location) => location.pathname });
  const basePath = `/dcim/bridges/${bridgeId}`;
  const active = activeTab(pathname, basePath, BRIDGE_TABS);

  return (
    <div className="space-y-6">
      <BridgeHeader bridge={bridge}>
        <ResponsiveNavTabs
          tabs={BRIDGE_TABS.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
          activeValue={active ? tabHref(basePath, active) : ''}
        />
      </BridgeHeader>
      <Outlet />
    </div>
  );
}

function BridgeHeader({ bridge, children }: { bridge: BridgeResponse; children: ReactNode }) {
  return (
    <PageHeader
      title={<TypewriterText text={bridge.name} />}
      meta={
        <div className="flex flex-wrap items-center gap-2">
          <ClickToCopyString value={bridge.id} />
          <Badge variant={bridge.online ? 'success' : 'destructive'}>{bridge.online ? 'Online' : 'Offline'}</Badge>
          {bridge.is_leader && (
            <Badge variant="info" className="gap-1">
              <Crown className="h-3 w-3" />
              Leader
            </Badge>
          )}
          {bridge.status && (
            <Badge variant={getBridgeStatusBadgeVariant(bridge.status)}>{capitalizeFirstLetter(bridge.status)}</Badge>
          )}
          {bridge.type && (
            <Badge variant={getBridgeTypeBadgeVariant(bridge.type)}>{capitalizeFirstLetter(bridge.type)}</Badge>
          )}
          {bridge.zone?.name &&
            (bridge.zone.id ? (
              <EntityChip kind="zone" id={bridge.zone.id} label={bridge.zone.name} />
            ) : (
              <Badge variant="secondary" className="h-6 px-2">
                <Warehouse className="mr-1.5 h-3 w-3" />
                {bridge.zone.name}
              </Badge>
            ))}
        </div>
      }
      tags={<TagsEditor key={bridge.id} objectType="DEVICE" objectId={bridge.id} />}
    >
      {children}
    </PageHeader>
  );
}
