import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { CIRCUIT_GROUP_TABS } from '~/lib/listing-tabs';
import { CircuitsTable } from '../-circuits-table';

const CircuitIcon = entityIcon('circuit');

export const Route = createFileRoute('/_app/circuits/circuits/')({
  component: CircuitsPage,
});

function CircuitsPage() {
  useDocumentTitle('Circuits');

  const createButton = (
    <ButtonLink to="/circuits/circuits/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Circuit
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Circuits"
        description="Provider circuits with the zone or provider network each side ends on."
        actions={createButton}
      >
        <ListingTabs tabs={CIRCUIT_GROUP_TABS} />
      </PageHeader>
      <CircuitsTable
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <CircuitIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No circuits yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Record a provider circuit, then add its A and Z terminations on the circuit page.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
