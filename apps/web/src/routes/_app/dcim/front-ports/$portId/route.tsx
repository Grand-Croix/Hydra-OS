import { isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { PortDetailLayout } from '~/components/ports/port-detail';
import { PORT_KINDS } from '~/components/ports/port-kinds';

const config = PORT_KINDS.frontPort;

export const Route = createFileRoute('/_app/dcim/front-ports/$portId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Front Port') },
  loader: ({ context: { queryClient }, params }) => config.loadItem(queryClient, params.portId),
  component: FrontPortLayout,
});

function FrontPortLayout() {
  const { portId } = Route.useParams();
  return (
    <PortDetailLayout kind="frontPort" portId={portId}>
      <Outlet />
    </PortDetailLayout>
  );
}
