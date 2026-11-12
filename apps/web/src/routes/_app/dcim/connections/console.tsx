import { createFileRoute } from '@tanstack/react-router';
import { ConsoleConnectionTable } from '~/components/connections/connection-table';
import { ConnectionPage } from './-connection-page';

export const Route = createFileRoute('/_app/dcim/connections/console')({
  staticData: { breadcrumb: 'Console Connections' },
  component: ConsoleConnectionsPage,
});

function ConsoleConnectionsPage() {
  return (
    <ConnectionPage title="Console Connections" description="Which console server port each console port is cabled to.">
      <ConsoleConnectionTable />
    </ConnectionPage>
  );
}
