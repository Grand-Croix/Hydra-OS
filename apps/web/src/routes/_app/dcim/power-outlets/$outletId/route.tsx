import { isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { PortDetailLayout } from '~/components/ports/port-detail';
import { PORT_KINDS } from '~/components/ports/port-kinds';

const config = PORT_KINDS.powerOutlet;

export const Route = createFileRoute('/_app/dcim/power-outlets/$outletId')({
  staticData: { breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Power Outlet') },
  loader: ({ context: { queryClient }, params }) => config.loadItem(queryClient, params.outletId),
  component: PowerOutletLayout,
});

function PowerOutletLayout() {
  const { outletId } = Route.useParams();
  return (
    <PortDetailLayout kind="powerOutlet" portId={outletId}>
      <Outlet />
    </PortDetailLayout>
  );
}
