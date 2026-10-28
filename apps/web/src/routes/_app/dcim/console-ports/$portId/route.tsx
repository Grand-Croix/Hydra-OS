import { Outlet, createFileRoute } from '@tanstack/react-router';
import { PortDetailLayout } from '~/components/ports/port-detail';
import { PORT_KINDS, type PortRow } from '~/components/ports/port-kinds';

const config = PORT_KINDS.console;

export const Route = createFileRoute('/_app/dcim/console-ports/$portId')({
  staticData: { breadcrumb: (data) => (data as PortRow)?.name ?? 'Console Port' },
  loader: ({ context: { queryClient }, params }) => config.loadItem(queryClient, params.portId),
  component: ConsolePortLayout,
});

function ConsolePortLayout() {
  const { portId } = Route.useParams();
  return (
    <PortDetailLayout kind="console" portId={portId}>
      <Outlet />
    </PortDetailLayout>
  );
}
