import { createFileRoute } from '@tanstack/react-router';
import { PrefixesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/roles/$roleId/prefixes')({
  staticData: { breadcrumb: 'Prefixes' },
  component: IpamRolePrefixes,
});

function IpamRolePrefixes() {
  const { roleId } = Route.useParams();
  return (
    <PrefixesCard
      filter={{ prefixRoleId: roleId }}
      description="Prefixes that carry this role."
      emptyMessage="No prefixes with this role"
    />
  );
}
