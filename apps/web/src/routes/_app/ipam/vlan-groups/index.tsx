import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { VlanGroupsTable } from '~/components/vlan-groups/vlan-group-table';
import { VLAN_GROUP_TABS } from '~/lib/listing-tabs';

const VlanGroupIcon = entityIcon('vlanGroup');

export const Route = createFileRoute('/_app/ipam/vlan-groups/')({
  component: VlanGroupsPage,
});

function VlanGroupsPage() {
  useDocumentTitle('VLAN Groups');

  const createButton = (
    <ButtonLink to="/ipam/vlan-groups/create">
      <Plus className="mr-2 h-4 w-4" />
      Create VLAN Group
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="VLAN Groups"
        description="VID ranges per zone, plus the global groups every organization can use."
        actions={createButton}
      >
        <ListingTabs tabs={VLAN_GROUP_TABS} />
      </PageHeader>
      <VlanGroupsTable
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <VlanGroupIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No VLAN groups yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                A VLAN group reserves a VID range in a zone so VLANs there do not collide.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
