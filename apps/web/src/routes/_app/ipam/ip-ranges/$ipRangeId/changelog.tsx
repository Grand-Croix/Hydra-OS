import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/ip-ranges/$ipRangeId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: IpRangeChangelog,
});

function IpRangeChangelog() {
  const { ipRangeId } = Route.useParams();
  return <ChangelogTab tableName="IpRange" pk={ipRangeId} subject="IP range" />;
}
