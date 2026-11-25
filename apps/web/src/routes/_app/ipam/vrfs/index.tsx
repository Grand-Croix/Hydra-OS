import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { VrfsTable } from '~/components/vrfs/vrf-table';
import { ADDRESSING_GROUP_TABS } from '~/lib/listing-tabs';

const VrfIcon = entityIcon('vrf');

export const Route = createFileRoute('/_app/ipam/vrfs/')({
  component: VrfsPage,
});

function VrfsPage() {
  useDocumentTitle('VRFs');

  const createButton = (
    <ButtonLink to="/ipam/vrfs/create">
      <Plus className="mr-2 h-4 w-4" />
      Create VRF
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="VRFs"
        description="Routing tables that keep each tenant's prefixes and addresses apart, with what each one holds."
        actions={createButton}
      >
        <ListingTabs tabs={ADDRESSING_GROUP_TABS} />
      </PageHeader>
      <VrfsTable
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <VrfIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No VRFs yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                A VRF lets the same address space exist once per tenant. Create one to start isolating routes.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
