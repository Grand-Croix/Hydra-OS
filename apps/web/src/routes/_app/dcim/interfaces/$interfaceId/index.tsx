import { createFileRoute } from '@tanstack/react-router';
import { InterfaceDetailOverview } from '~/components/interfaces/interface-detail';

export const Route = createFileRoute('/_app/dcim/interfaces/$interfaceId/')({
  component: InterfaceOverview,
});

function InterfaceOverview() {
  const { interfaceId } = Route.useParams();
  return <InterfaceDetailOverview interfaceId={interfaceId} />;
}
