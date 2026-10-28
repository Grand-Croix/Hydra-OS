import { createFileRoute, Outlet, useLocation, useMatches } from '@tanstack/react-router';

import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { CommissionServersButton } from '~/components/commission-servers-button';
export const Route = createFileRoute('/_app/dcim/servers')({
  staticData: { breadcrumb: 'Servers' },
  component: ServersLayout,
});

function ServersLayout() {
  useDocumentTitle('Servers');

  const matches = useMatches();
  const location = useLocation();
  const isServerSubPage = matches.some((m) => m.routeId.includes('$deviceId'));

  if (isServerSubPage) {
    return <Outlet />;
  }

  const activeTab = location.pathname.endsWith('/decommissioned') ? 'decommissioned' : 'active';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Servers"
        description={
          activeTab === 'decommissioned'
            ? 'Servers that have been decommissioned and are no longer active.'
            : 'View and manage the physical servers in your zones.'
        }
        actions={<CommissionServersButton />}
      >
        <ResponsiveNavTabs
          tabs={[
            { name: 'Active Servers', href: '/dcim/servers', value: 'active' },
            { name: 'Decommissioned Servers', href: '/dcim/servers/decommissioned', value: 'decommissioned' },
          ]}
          activeValue={activeTab}
        />
      </PageHeader>
      <Card>
        <CardContent>
          <Outlet />
        </CardContent>
      </Card>
    </div>
  );
}
