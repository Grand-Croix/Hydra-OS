import { createFileRoute } from '@tanstack/react-router';
import { PowerConnectionTable } from '~/components/connections/connection-table';
import { ConnectionPage } from './-connection-page';

export const Route = createFileRoute('/_app/dcim/connections/power')({
  staticData: { breadcrumb: 'Power Connections' },
  component: PowerConnectionsPage,
});

function PowerConnectionsPage() {
  return (
    <ConnectionPage title="Power Connections" description="Which PDU outlet each power port draws from.">
      <PowerConnectionTable />
    </ConnectionPage>
  );
}
