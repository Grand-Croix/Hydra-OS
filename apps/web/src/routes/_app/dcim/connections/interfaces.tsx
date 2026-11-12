import { createFileRoute } from '@tanstack/react-router';
import { InterfaceConnectionTable } from '~/components/connections/connection-table';
import { ConnectionPage } from './-connection-page';

export const Route = createFileRoute('/_app/dcim/connections/interfaces')({
  staticData: { breadcrumb: 'Interface Connections' },
  component: InterfacesConnectionsPage,
});

function InterfacesConnectionsPage() {
  return (
    <ConnectionPage
      title="Interface Connections"
      description="Which interface each interface is cabled to, through any patch panels in between."
    >
      <InterfaceConnectionTable />
    </ConnectionPage>
  );
}
