import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { IpRangeTable } from '~/components/ip-ranges/ip-range-table';
import { ADDRESSING_GROUP_TABS } from '~/lib/listing-tabs';

const IpRangeIcon = entityIcon('ipRange');

export const Route = createFileRoute('/_app/ipam/ip-ranges/')({
  component: IpRangesPage,
});

function IpRangesPage() {
  useDocumentTitle('IP Ranges');

  const createButton = (
    <ButtonLink to="/ipam/ip-ranges/create">
      <Plus className="mr-2 h-4 w-4" />
      Create IP Range
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="IP Ranges"
        description="Contiguous address pools carved out of a prefix, such as DHCP pools and reserved blocks."
        actions={createButton}
      >
        <ListingTabs tabs={ADDRESSING_GROUP_TABS} />
      </PageHeader>
      <IpRangeTable
        name="ip-ranges"
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <IpRangeIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No IP ranges yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Carve a range out of a prefix to reserve a DHCP pool or an allocation block.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
