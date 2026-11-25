import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router';
import { Crown, EthernetPort, Hash, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';

import type { ZoneControllerResponse } from '@repo/api-client';
import { withSharedDeviceTabs } from '@repo/domain-ui/components/device-views';
import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { activeTab, tabHref, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFact, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';

import { TypewriterText } from '@repo/ui/components/typewriter-text';
import {
  capitalizeFirstLetter,
  getZoneControllerStatusBadgeVariant,
  getZoneControllerTypeBadgeVariant,
} from '@repo/utils';
import { DeviceLocationFacts } from '~/components/devices/device-chips';
import { zctrlQueryKey } from '~/components/devices/device-tab-sources';
import { useDeviceAccess } from '~/components/devices/use-device-access';
import { TagsEditor } from '~/components/tags-editor';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId')({
  staticData: {
    breadcrumb: (data) => (data as ZoneControllerResponse)?.name ?? 'Zone Controller',
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: zctrlQueryKey(params.zctrlId),
      queryFn: () =>
        tsr.getZctrlById.query({
          params: { zctrlId: params.zctrlId },
        }),
    });

    if (response.status !== 200) {
      throw new Error('Failed to load zone controller');
    }

    return response.body;
  },
  component: ZctrlLayout,
});

const ZCTRL_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Interfaces', segment: 'interfaces' },
  { name: 'Netplan', segment: 'netplan' },
  { name: 'Metadata', segment: 'metadata' },
];

function ZctrlLayout() {
  const zctrl = Route.useLoaderData();
  const { zctrlId } = Route.useParams();
  const pathname = useLocation({ select: (location) => location.pathname });
  const basePath = `/dcim/zctrls/${zctrlId}`;
  const tabs = withSharedDeviceTabs(ZCTRL_TABS, zctrl, 'netplan');
  const active = activeTab(pathname, basePath, tabs);

  return (
    <div className="space-y-6">
      <ZctrlHeader zctrl={zctrl}>
        <ResponsiveNavTabs
          tabs={tabs.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
          activeValue={active ? tabHref(basePath, active) : ''}
        />
      </ZctrlHeader>
      <Outlet />
    </div>
  );
}

function ZctrlHeader({ zctrl, children }: { zctrl: ZoneControllerResponse; children: ReactNode }) {
  const access = useDeviceAccess();
  return (
    <PageHeader
      variant="detail"
      title={<TypewriterText text={zctrl.name} />}
      meta={
        <>
          <Badge variant={zctrl.online ? 'success' : 'destructive'}>{zctrl.online ? 'Online' : 'Offline'}</Badge>
          {zctrl.is_leader && (
            <Badge variant="info" className="gap-1">
              <Crown className="h-3 w-3" />
              Leader
            </Badge>
          )}
          {zctrl.status && (
            <Badge variant={getZoneControllerStatusBadgeVariant(zctrl.status)}>
              {capitalizeFirstLetter(zctrl.status)}
            </Badge>
          )}
          {zctrl.type && (
            <Badge variant={getZoneControllerTypeBadgeVariant(zctrl.type)}>{capitalizeFirstLetter(zctrl.type)}</Badge>
          )}
        </>
      }
      facts={
        <>
          <DeviceLocationFacts device={zctrl} />
          <HeaderFactLink
            to="/dcim/zctrls/$zctrlId/interfaces"
            params={{ zctrlId: zctrl.id }}
            label="Interfaces"
            icon={EthernetPort}
          >
            {`${zctrl.interfaces.length} (${zctrl.interfaces.filter((iface) => iface.mgmt_only).length} mgmt)`}
          </HeaderFactLink>
          <HeaderFact label="Serial" icon={Hash}>
            {zctrl.serial}
          </HeaderFact>
        </>
      }
      tags={<TagsEditor key={zctrl.id} objectType="DEVICE" objectId={zctrl.id} />}
      actions={
        access.canEdit && (
          <ButtonLink
            variant="outline"
            size="sm"
            disabled={access.pending}
            to="/dcim/zctrls/$zctrlId/edit"
            params={{ zctrlId: zctrl.id }}
          >
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </ButtonLink>
        )
      }
    >
      {children}
    </PageHeader>
  );
}
