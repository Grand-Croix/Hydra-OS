import type { DcimInterfaceDetail } from '@repo/api-client';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { InterfaceDetailLayout } from '~/components/interfaces/interface-detail';
import { loadInterface } from '~/components/interfaces/use-interface';

export const Route = createFileRoute('/_app/dcim/interfaces/$interfaceId')({
  staticData: { breadcrumb: (data) => (data as DcimInterfaceDetail)?.name ?? 'Interface' },
  loader: ({ context: { queryClient }, params }) => loadInterface(queryClient, params.interfaceId),
  component: InterfaceLayout,
});

function InterfaceLayout() {
  const { interfaceId } = Route.useParams();
  return (
    <InterfaceDetailLayout interfaceId={interfaceId}>
      <Outlet />
    </InterfaceDetailLayout>
  );
}
