import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { CableTable } from '~/components/cables/cable-table';
import { entityIcon } from '~/components/entity-chip';
import { CABLE_GROUP_TABS } from '~/lib/listing-tabs';

const CableIcon = entityIcon('cable');

export const Route = createFileRoute('/_app/dcim/cables/')({
  component: CablesPage,
});

function CablesPage() {
  useDocumentTitle('Cables');

  const createButton = (
    <ButtonLink to="/dcim/cables/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Cable
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cables"
        description="Every cable with the device and port on each end, flagged when an end is missing or the ends disagree."
        actions={createButton}
      >
        <ListingTabs tabs={CABLE_GROUP_TABS} />
      </PageHeader>
      <CableTable
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <CableIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No cables yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Record a cable to see what each port is plugged into.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
