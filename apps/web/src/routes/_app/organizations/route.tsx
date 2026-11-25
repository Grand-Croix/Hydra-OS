import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { useMemo } from 'react';
import { usePermissions } from '~/hooks/use-permissions';
import { visibleOrganizationTabs } from '~/lib/organization-tabs';

export const Route = createFileRoute('/_app/organizations')({
  staticData: { breadcrumb: 'Organization Settings' },
  component: OrganizationLayout,
});

function OrganizationLayout() {
  useDocumentTitle('Organization Settings');
  const { can } = usePermissions();

  const tabs = useMemo(() => visibleOrganizationTabs(can), [can]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Settings"
        description="Members, roles, API keys, service users, webhooks, event log and settings of the active organization."
      >
        <ListingTabs tabs={tabs} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
