import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: PrefixChangelog,
});

function PrefixChangelog() {
  const { prefixId } = Route.useParams();
  return <ChangelogTab tableName="Prefix" pk={prefixId} subject="prefix" />;
}
