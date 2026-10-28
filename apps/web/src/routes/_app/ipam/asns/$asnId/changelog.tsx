import { createFileRoute } from '@tanstack/react-router';
import { ChangelogTab } from '~/components/changelog-tab';

export const Route = createFileRoute('/_app/ipam/asns/$asnId/changelog')({
  staticData: { breadcrumb: 'Changelog' },
  component: AsnChangelog,
});

function AsnChangelog() {
  const { asnId } = Route.useParams();
  return <ChangelogTab tableName="Asn" pk={asnId} subject="ASN" />;
}
