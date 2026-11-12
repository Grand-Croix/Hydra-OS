import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { usePermissions } from '~/hooks/use-permissions';
import { CABLE_GROUP_TABS } from '~/lib/listing-tabs';

export function ConnectionPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  useDocumentTitle(title);
  const { can } = usePermissions();

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        actions={
          can('dcim', 'create') && (
            <ButtonLink to="/dcim/cables/create">
              <Plus className="mr-2 h-4 w-4" />
              Create Cable
            </ButtonLink>
          )
        }
      >
        <ListingTabs tabs={CABLE_GROUP_TABS} />
      </PageHeader>
      {children}
    </div>
  );
}
