import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: VrfChangelog,
});

function VrfChangelog() {
  const { vrfId } = Route.useParams();
  return <ChangelogTab tableName="Vrf" pk={vrfId} subject="VRF" />;
}
