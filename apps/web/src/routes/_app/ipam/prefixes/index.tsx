import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { type PrefixView, PrefixViewToggle } from '@repo/domain-ui/components/prefix-view-toggle';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, useLocation, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PrefixTable } from '~/components/prefixes/prefix-table';
import { PrefixTreeView } from '~/components/prefixes/prefix-tree-view';
import { ADDRESSING_GROUP_TABS } from '~/lib/listing-tabs';

const PrefixIcon = entityIcon('prefix');

export const Route = createFileRoute('/_app/ipam/prefixes/')({
  component: PrefixesPage,
});

/** Table or tree, kept in `?view=` beside the shared `filters` param so switching keeps the VRF and zone pills. */
function usePrefixView() {
  const search: Record<string, unknown> = useLocation().search;
  const navigate = useNavigate({ from: Route.fullPath });
  const view: PrefixView = search.view === 'tree' ? 'tree' : 'table';
  const setView = (next: PrefixView) =>
    navigate({ search: (prev) => ({ ...prev, view: next === 'tree' ? 'tree' : undefined, page: undefined }) });
  return { view, setView };
}

function PrefixesPage() {
  useDocumentTitle('Prefixes');
  const { view, setView } = usePrefixView();

  const createButton = (
    <ButtonLink to="/ipam/prefixes/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Prefix
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prefixes"
        description="IPv4 and IPv6 networks, with their VRF, zone, VLAN and how much of each is in use."
        actions={
          <>
            {createButton}
            <PrefixViewToggle view={view} onChange={setView} />
          </>
        }
      >
        <ListingTabs tabs={ADDRESSING_GROUP_TABS} />
      </PageHeader>
      {view === 'tree' ? (
        <PrefixTreeView />
      ) : (
        <PrefixTable
          name="prefixes"
          blankSlate={
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <PrefixIcon className="text-text-muted mb-4 h-12 w-12" />
                <h3 className="mb-2 text-lg font-semibold">No prefixes yet</h3>
                <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                  Add a prefix to start allocating IP ranges and addresses from it.
                </p>
                {createButton}
              </CardContent>
            </Card>
          }
        />
      )}
    </div>
  );
}
