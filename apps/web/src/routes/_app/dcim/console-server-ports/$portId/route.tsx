import { Outlet, createFileRoute } from '@tanstack/react-router';
import { PortDetailLayout } from '~/components/ports/port-detail';
import { PORT_KINDS, type PortRow } from '~/components/ports/port-kinds';

const config = PORT_KINDS.consoleServer;

export const Route = createFileRoute('/_app/dcim/console-server-ports/$portId')({
  staticData: { breadcrumb: (data) => (data as PortRow)?.name ?? 'Console Server Port' },
  loader: ({ context: { queryClient }, params }) => config.loadItem(queryClient, params.portId),
  component: ConsoleServerPortLayout,
});

function ConsoleServerPortLayout() {
  const { portId } = Route.useParams();
  return (
    <PortDetailLayout kind="consoleServer" portId={portId}>
      <Outlet />
    </PortDetailLayout>
  );
}
