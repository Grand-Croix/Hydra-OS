import { isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { PortDetailLayout } from '~/components/ports/port-detail';
import { PORT_KINDS } from '~/components/ports/port-kinds';

const config = PORT_KINDS.rearPort;

export const Route = createFileRoute('/_app/dcim/rear-ports/$portId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Rear Port') },
  loader: ({ context: { queryClient }, params }) => config.loadItem(queryClient, params.portId),
  component: RearPortLayout,
});

function RearPortLayout() {
  const { portId } = Route.useParams();
  return (
    <PortDetailLayout kind="rearPort" portId={portId}>
      <Outlet />
    </PortDetailLayout>
  );
}
