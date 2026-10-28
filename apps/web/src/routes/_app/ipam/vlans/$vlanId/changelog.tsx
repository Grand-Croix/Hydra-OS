import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/vlans/$vlanId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: VlanChangelog,
});

function VlanChangelog() {
  const { vlanId } = Route.useParams();
  return <ChangelogTab tableName="Vlan" pk={vlanId} subject="VLAN" />;
}
