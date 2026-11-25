import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { IpAddressTable } from '~/components/ip-addresses/ip-address-table';
import { ADDRESSING_GROUP_TABS } from '~/lib/listing-tabs';

const IpAddressIcon = entityIcon('ipAddress');

export const Route = createFileRoute('/_app/ipam/ip-addresses/')({
  component: IpAddressesPage,
});

function IpAddressesPage() {
  useDocumentTitle('IP Addresses');

  const createButton = (
    <ButtonLink to="/ipam/ip-addresses/create">
      <Plus className="mr-2 h-4 w-4" />
      Create IP Address
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="IP Addresses"
        description="Individual addresses with their VRF, and the zone, device and interface they are assigned to."
        actions={createButton}
      >
        <ListingTabs tabs={ADDRESSING_GROUP_TABS} />
      </PageHeader>
      <IpAddressTable
        name="ip-addresses"
        blankSlate={
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <IpAddressIcon className="text-text-muted mb-4 h-12 w-12" />
              <h3 className="mb-2 text-lg font-semibold">No IP addresses yet</h3>
              <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
                Add an IP address to assign it to a device interface.
              </p>
              {createButton}
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
