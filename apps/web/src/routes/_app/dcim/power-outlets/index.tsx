import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PortList } from '~/components/ports/port-list';
import { PORT_GROUP_TABS } from '~/lib/listing-tabs';

const PortIcon = entityIcon('powerOutlet');

export const Route = createFileRoute('/_app/dcim/power-outlets/')({
  component: PowerOutletsPage,
});

function PowerOutletsPage() {
  useDocumentTitle('Power Outlets');

  const createButton = (
    <ButtonLink to="/dcim/power-outlets/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Power Outlet
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Power Outlets"
        description="PDU outlets, with the inlet that feeds each one and the device power port cabled to it."
        actions={createButton}
      >
        <ListingTabs tabs={PORT_GROUP_TABS} />
      </PageHeader>
      <PortList
        kind="powerOutlet"
        name="power-outlets"
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <PortIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No power outlets yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Add the outlets of each PDU so the devices they power can be traced.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
