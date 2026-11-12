import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { VlansTable } from '~/components/vlans/vlan-table';
import { VLAN_GROUP_TABS } from '~/lib/listing-tabs';

const VlanIcon = entityIcon('vlan');

export const Route = createFileRoute('/_app/ipam/vlans/')({
  component: VlansPage,
});

function VlansPage() {
  useDocumentTitle('VLANs');

  const createButton = (
    <ButtonLink to="/ipam/vlans/create">
      <Plus className="mr-2 h-4 w-4" />
      Create VLAN
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="VLANs"
        description="Layer-2 segments by VID, with the zone, group and VRF each one belongs to."
        actions={createButton}
      >
        <ListingTabs tabs={VLAN_GROUP_TABS} />
      </PageHeader>
      <VlansTable
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <VlanIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No VLANs yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                A VLAN tags the traffic of the prefixes assigned to it. Create one to start segmenting a zone.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
