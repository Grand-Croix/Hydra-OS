import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { InterfaceTable } from '~/components/interfaces/interface-table';

const InterfaceIcon = entityIcon('interface');

export const Route = createFileRoute('/_app/dcim/interfaces/')({
  component: InterfacesPage,
});

function InterfacesPage() {
  useDocumentTitle('Interfaces');

  const createButton = (
    <ButtonLink to="/dcim/interfaces/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Interface
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interfaces"
        description="Network interfaces on every device, with their addresses and what each one is cabled to."
        actions={createButton}
      />
      <InterfaceTable
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <InterfaceIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No interfaces yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Discovery creates interfaces when a device boots; add one by hand for devices it cannot reach.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
