import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router';
import { Crown } from 'lucide-react';
import type { ReactNode } from 'react';

import type { BridgeResponse } from '@repo/api-client';
import { DeviceRoleBadge, MetaFact, withSharedDeviceTabs } from '@repo/domain-ui/components/device-views';
import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { activeTab, tabHref, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { Badge } from '@repo/ui/components/badge';
import { PageHeader } from '@repo/ui/components/page-header';

import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { capitalizeFirstLetter, getBridgeStatusBadgeVariant, getBridgeTypeBadgeVariant } from '@repo/utils';
import { DeviceLocationPath, DeviceModelChip } from '~/components/devices/device-chips';
import { bridgeQueryKey } from '~/components/devices/device-tab-sources';
import { TagsEditor } from '~/components/tags-editor';
import { tsr } from '~/lib/api';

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
  const tabs = withSharedDeviceTabs(BRIDGE_TABS, bridge, 'netplan');
  const active = activeTab(pathname, basePath, tabs);

  return (
    <div className="space-y-6">
      <BridgeHeader bridge={bridge}>
        <ResponsiveNavTabs
          tabs={tabs.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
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
          <DeviceRoleBadge label="Bridge" summary={null} />
          {bridge.deviceModel && <DeviceModelChip model={bridge.deviceModel} />}
          <DeviceLocationPath device={bridge} />
          {bridge.serial && <MetaFact label="Serial">{bridge.serial}</MetaFact>}
          {bridge.assetTag && <MetaFact label="Asset tag">{bridge.assetTag}</MetaFact>}
        </div>
      }
      tags={<TagsEditor key={bridge.id} objectType="DEVICE" objectId={bridge.id} />}
    >
      {children}
    </PageHeader>
  );
}
