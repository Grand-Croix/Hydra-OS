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

const PortIcon = entityIcon('rearPort');

export const Route = createFileRoute('/_app/dcim/rear-ports/')({
  component: RearPortsPage,
});

function RearPortsPage() {
  useDocumentTitle('Rear Ports');

  const createButton = (
    <ButtonLink to="/dcim/rear-ports/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Rear Port
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rear Ports"
        description="Patch panel rear ports, with the front ports mapped onto each one."
        actions={createButton}
      >
        <ListingTabs tabs={PORT_GROUP_TABS} />
      </PageHeader>
      <PortList
        kind="rearPort"
        name="rear-ports"
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <PortIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No rear ports yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Add the rear ports of each patch panel so front ports can map onto them.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
