import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { SessionsTable } from '../-sessions-table';
import { SessionFilterBar, useSessionFilters } from './-session-filters';

const SessionIcon = entityIcon('bgpSession');

export const Route = createFileRoute('/_app/bgp/sessions/')({
  component: BgpSessionsPage,
});

function BgpSessionsPage() {
  useDocumentTitle('BGP Sessions');
  const navigate = useNavigate();
  const filters = useSessionFilters();
  const hasFilters = Object.values(filters).some(Boolean);
  const updateSearch = (updater: (prev: Record<string, unknown>) => Record<string, unknown>) =>
    navigate({ to: '.', search: updater });

  const createButton = (
    <ButtonLink to="/bgp/sessions/create">
      <Plus className="mr-2 h-4 w-4" />
      Create BGP Session
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="BGP Sessions"
        description="Peerings between a local and a remote ASN on a device, with the policy they apply."
        actions={createButton}
      />
      <SessionsTable
        name="bgp-sessions"
        filter={filters}
        toolbar={<SessionFilterBar filters={filters} updateSearch={updateSearch} />}
        blankSlate={
          !hasFilters && (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <SessionIcon className="text-text-muted mb-4 h-12 w-12" />
                <h3 className="mb-2 text-lg font-semibold">No BGP sessions yet</h3>
                <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                  Record each transit or peering session on the device that runs it.
                </p>
                {createButton}
              </CardContent>
            </Card>
          )
        }
      />
    </div>
  );
}
