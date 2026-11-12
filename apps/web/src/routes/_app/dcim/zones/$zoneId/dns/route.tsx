import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router';

import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { activeTab, tabHref, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/dns')({
  staticData: { breadcrumb: 'DNS' },
  component: DnsLayout,
});

const DNS_TABS: readonly ServerTab[] = [
  { name: 'Configuration', segment: '' },
  { name: 'Domains', segment: 'domains' },
];

function DnsLayout() {
  const { zoneId } = Route.useParams();
  const pathname = useLocation({ select: (location) => location.pathname });
  const basePath = `/dcim/zones/${zoneId}/dns`;
  const active = activeTab(pathname, basePath, DNS_TABS);

  return (
    <div className="space-y-4">
      <ResponsiveNavTabs
        tabs={DNS_TABS.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
        activeValue={active ? tabHref(basePath, active) : ''}
      />
      <Outlet />
    </div>
  );
}
