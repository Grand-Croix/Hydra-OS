import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: IpAddressChangelog,
});

function IpAddressChangelog() {
  const { ipAddressId } = Route.useParams();
  return <ChangelogTab tableName="IpAddress" pk={ipAddressId} subject="IP address" />;
}
