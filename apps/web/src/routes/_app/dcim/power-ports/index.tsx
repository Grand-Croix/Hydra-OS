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

const PortIcon = entityIcon('powerPort');

export const Route = createFileRoute('/_app/dcim/power-ports/')({
  component: PowerPortsPage,
});

function PowerPortsPage() {
  useDocumentTitle('Power Ports');

  const createButton = (
    <ButtonLink to="/dcim/power-ports/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Power Port
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Power Ports"
        description="Power supply inputs on devices, with the PDU outlet each one draws from and its redundancy feed."
        actions={createButton}
      >
        <ListingTabs tabs={PORT_GROUP_TABS} />
      </PageHeader>
      <PortList
        kind="powerPort"
        name="power-ports"
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <PortIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No power ports yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Add the power supply inputs of each device so their feeds can be traced.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
