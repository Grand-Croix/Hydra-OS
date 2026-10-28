import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/roles/$roleId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: IpamRoleChangelog,
});

function IpamRoleChangelog() {
  const { roleId } = Route.useParams();
  return <ChangelogTab tableName="IpamPrefixVlanRole" pk={roleId} subject="IPAM role" />;
}
