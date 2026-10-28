import type { DcimCable } from '@repo/api-client';
import { cableLabel } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { CableDetailLayout } from '~/components/cables/cable-detail';
import { loadCable } from '~/components/cables/use-cable';

export const Route = createFileRoute('/_app/dcim/cables/$cableId')({
  staticData: { breadcrumb: (data) => (data ? cableLabel(data as DcimCable) : 'Cable') },
  loader: ({ context: { queryClient }, params }) => loadCable(queryClient, params.cableId),
  component: CableRoute,
});

function CableRoute() {
  const { cableId } = Route.useParams();
  return (
    <CableDetailLayout cableId={cableId}>
      <Outlet />
    </CableDetailLayout>
  );
}
