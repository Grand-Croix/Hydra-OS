import { createFileRoute, Outlet } from '@tanstack/react-router';

import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import type { NavTab } from '@repo/ui/lib/nav';

const ACCOUNT_TABS: NavTab[] = [
  { title: 'User Profile', url: '/account/profile' },
  { title: 'SSH Keys', url: '/account/ssh-keys' },
  { title: 'Cloud-init Templates', url: '/account/cloud-init-templates' },
  { title: 'Notifications', url: '/account/notifications' },
  { title: 'Theme', url: '/account/theme' },
];

export const Route = createFileRoute('/_app/account')({
  staticData: { breadcrumb: 'Account Settings' },
  component: AccountSettingsLayout,
});

function AccountSettingsLayout() {
  useDocumentTitle('Account Settings');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Settings"
        description="Your profile, SSH keys, cloud-init templates, notifications, and theme."
      >
        <ListingTabs tabs={ACCOUNT_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
