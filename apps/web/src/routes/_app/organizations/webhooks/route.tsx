import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, Outlet } from '@tanstack/react-router';

import { DeliveriesCard } from './-deliveries-card';
import { WebhookStatsCards } from './-stats-cards';
import { WebhooksCard } from './-webhooks-card';

export const Route = createFileRoute('/_app/organizations/webhooks')({
  staticData: { breadcrumb: 'Webhooks' },
  component: WebhooksPage,
});

function WebhooksPage() {
  useDocumentTitle('Webhooks');

  return (
    <>
      <div className="space-y-4">
        <WebhooksCard />
        <DeliveriesCard />
        <WebhookStatsCards />
      </div>
      <Outlet />
    </>
  );
}
