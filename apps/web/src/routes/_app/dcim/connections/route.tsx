import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { usePermissions } from '~/hooks/use-permissions';
import { CONNECTION_TABS, CONNECTIONS_PATH } from './-connection-tabs';

export const Route = createFileRoute('/_app/dcim/connections')({
  staticData: { breadcrumb: 'Connections' },
  component: ConnectionsLayout,
});

function ConnectionsLayout() {
  useDocumentTitle('Connections');
  const { can } = usePermissions();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connections"
        description="What each port is cabled to: every cable, and the interface, console and power links it makes."
        actions={
          can('dcim', 'create') && (
            <ButtonLink to="/dcim/cables/create">
              <Plus className="mr-2 h-4 w-4" />
              Create Cable
            </ButtonLink>
          )
        }
      >
        <DetailTabs basePath={CONNECTIONS_PATH} tabs={CONNECTION_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
