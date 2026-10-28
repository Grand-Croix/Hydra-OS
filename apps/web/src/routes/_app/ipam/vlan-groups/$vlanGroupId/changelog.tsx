import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/vlan-groups/$vlanGroupId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: VlanGroupChangelog,
});

function VlanGroupChangelog() {
  const { vlanGroupId } = Route.useParams();
  return <ChangelogTab tableName="VlanGroup" pk={vlanGroupId} subject="VLAN group" />;
}
