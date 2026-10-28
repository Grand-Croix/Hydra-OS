import { isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { PortDetailLayout } from '~/components/ports/port-detail';
import { PORT_KINDS } from '~/components/ports/port-kinds';

const config = PORT_KINDS.powerPort;

export const Route = createFileRoute('/_app/dcim/power-ports/$portId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Power Port') },
  loader: ({ context: { queryClient }, params }) => config.loadItem(queryClient, params.portId),
  component: PowerPortLayout,
});

function PowerPortLayout() {
  const { portId } = Route.useParams();
  return (
    <PortDetailLayout kind="powerPort" portId={portId}>
      <Outlet />
    </PortDetailLayout>
  );
}
