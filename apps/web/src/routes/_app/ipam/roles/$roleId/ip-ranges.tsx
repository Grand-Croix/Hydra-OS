import { createFileRoute } from '@tanstack/react-router';
import { IpRangesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/roles/$roleId/ip-ranges')({
  staticData: { breadcrumb: 'IP ranges' },
  component: IpamRoleIpRanges,
});

function IpamRoleIpRanges() {
  const { roleId } = Route.useParams();
  return (
    <IpRangesCard
      filter={{ roleId }}
      description="IP ranges that carry this role."
      emptyMessage="No IP ranges with this role"
    />
  );
}
