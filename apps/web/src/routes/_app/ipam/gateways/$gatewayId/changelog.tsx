import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/gateways/$gatewayId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: GatewayChangelog,
});

function GatewayChangelog() {
  const { gatewayId } = Route.useParams();
  return <ChangelogTab tableName="Gateway" pk={gatewayId} subject="gateway" />;
}
